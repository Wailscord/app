import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import type { Embed, Message } from "@/discord/types";
import { emit, getChannel, getMessage, useChannelStore, useUserStore } from "@/stores";
import { useLurkingStore } from "@/stores/lurking";
import { useMessageStore } from "@/stores/message";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { MessageAccessories, type MessageAccessoriesProps } from "./MessageAccessories";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (s: string) => s }));
const official = { id: "643945264868098049", username: "Discord", global_name: null, discriminator: "0000", avatar: null, system: true, bot: true };
const now = Date.UTC(2026, 8, 24, 10);
const time = String((now - 36 * 3600000) / 1000);
const id = "1510000000000000123";
const policy = { type: "safety_policy_notice", fields: [{ name: "classification_id", value: id }, { name: "incident_time", value: time }] } satisfies Embed;
const notification = (extra: Record<string, string> = {}): Embed => ({
  type: "safety_system_notification", title: "sensitive", description: "sensitive",
  fields: Object.entries({ timestamp: time, icon_type: "default", theme: "danger", header: "Action taken", body: "Hello\n**there** <b>two</b>",
    ctas: "learn_more_link,unknown,policy_violation_detail,learn_more_link", learn_more_link: "https://support.discord.com/hc/en-us/articles/123",
    classification_id: id, internal: "sensitive", ...extra }).map(([name, value]) => ({ name, value })),
});
const states = [useChannelStore, useUserStore, useMessageStore, useLurkingStore, useStreamerMode];
function ready(patch: Partial<Message> = {}, recipient = official.id, type = 1) {
  vi.setSystemTime(now);
  const message: Message = { id: "1510000000000000000", channel_id: "40", type: 0, author: official, embeds: [policy],
    content: "", timestamp: new Date(now).toISOString(), edited_timestamp: null, mentions: [], mention_roles: [],
    attachments: [], mention_everyone: false, pinned: false, tts: false, ...patch };
  emit("READY", { user: { ...official, id: "1", system: false, bot: false }, users: [official, { ...official, id: "2" }],
    session_id: "current", auth_session_id_hash: "account", private_channels: [{ id: "40", type, recipient_ids: [recipient] }],
    guilds: [], cached_messages: { "40": [message] } });
  const cached = getMessage("40", message.id);
  assert(cached);
  return cached;
}
function render(message: Message, props: Partial<MessageAccessoriesProps> = {}) {
  const channel = getChannel("40");
  assert(channel);
  for (const store of states) Object.assign(store.getInitialState(), store.getState());
  return renderToStaticMarkup(<MessageAccessories message={message} channel={channel} spoilerEmbeds={false} onStickerMenu={vi.fn()} {...props} />);
}
afterEach(() => {
  emit("LOGOUT", null);
  useStreamerMode.setState({ enabled: false });
  for (const store of states) Object.assign(store.getInitialState(), store.getState());
  vi.useRealTimers();
  request.mockReset();
});

test("an original official DM shows the incident age without prefetching evidence or exposing classification IDs", () => {
  const html = render(ready());
  expect(html).toContain("You broke Discord");
  expect(html).toContain("Yesterday");
  expect(html).toContain("Learn more");
  expect(html).not.toContain(id);
  expect(request).not.toHaveBeenCalled();
});

test("verification actions belong to the live Discord inbox, never its previews or a bot with matching fields", () => {
  const embeds = [{ type: "age_verification_system_notification", fields: [{ name: "ctas", value: "retry" }] }];
  const message = ready({ embeds });
  expect(render(message)).toContain("ageVerificationCTA");
  expect(render(message, { forwarded: message })).not.toContain("ageVerificationCTA");
  expect(render(message, { preview: true })).not.toContain("ageVerificationCTA");
  expect(render(ready({ embeds, flags: 4 }))).not.toContain("ageVerificationCTA");
  expect(render(ready({ embeds, author: { ...official, id: "2" } }))).not.toContain("ageVerificationCTA");
  expect(render(ready({ embeds, webhook_id: "100" }))).not.toContain("ageVerificationCTA");
  expect(render(ready({ embeds, message_reference: { channel_id: "40", message_id: "1" } }))).not.toContain("ageVerificationCTA");
  expect(request).not.toHaveBeenCalled();
});

test("system CTAs preserve order, require their own fields, and never interpret body markup", () => {
  const show = (fields?: Record<string, string>) => render(ready({ embeds: [notification(fields)] }));
  const html = show();
  expect(html).toContain("Action taken");
  expect(html).toContain("**there** &lt;b&gt;two&lt;/b&gt;");
  expect(html).toMatch(/href="https:\/\/support.discord.com\/hc\/en-us\/articles\/123"[^]*Learn More[^]*See Details/);
  expect(html.match(/Learn More/g)).toHaveLength(1);
  expect(html).not.toMatch(/sensitive|classification_id|policy_violation_detail/);
  expect(show({ ctas: "unknown" })).not.toMatch(/Learn More|See Details/);
  expect(show({ classification_id: "../1" })).not.toContain("See Details");
  for (const learn_more_link of ["javascript:alert(1)", "http://discord.com/safety", "https://discord.com.evil.example/safety",
    "https://discord.com/oauth2/authorize", "https://discord.com:123/safety", "https://user@discord.com/guidelines"]) {
    const result = show({ learn_more_link });
    expect(result).not.toContain("Learn More");
    expect(result).toContain("See Details");
  }
  expect(request).not.toHaveBeenCalled();
});

test("a copied, hidden, mixed, substituted or stale message cannot offer an account action", () => {
  const row = ready();
  for (const context of [{ preview: true }, { isEditing: true }, { forwarded: row }, { spoilerEmbeds: true }]) {
    expect(render(row, context)).not.toContain("safetyNotice");
  }
  for (const patch of [{ author: { ...official, id: "2" } }, { author: { ...official, system: false } }, { webhook_id: "1" },
    { application_id: "2" }, { guild_id: "3" }, { message_reference: { channel_id: "41", message_id: "42" } },
    { flags: 4 }, { flags: 32768 }, { embeds: [policy, policy] }, { embeds: [{ ...policy, fields: [] }] },
    { embeds: [notification({ timestamp: "123seconds" })] }, { embeds: [{ ...policy, fields: [...policy.fields, { name: "classification_id", value: "1" }] }] },
  ]) expect(render(ready(patch))).not.toContain("safetyNotice");
  expect(render(ready({}, "2"))).not.toContain("safetyNotice");
  expect(render(ready({}, official.id, 3))).not.toContain("safetyNotice");
  const next = ready();
  expect(render(row)).not.toContain("safetyNotice");
  useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
  expect(render(next)).not.toContain("safetyNotice");
  expect(request).not.toHaveBeenCalled();
});
