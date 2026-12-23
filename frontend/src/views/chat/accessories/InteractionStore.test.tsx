import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import { emit, getChannel, getMessage, useChannelStore, useGuildStore, useMemberStore, useUserStore } from "@/stores";
import { loadApplication } from "@/stores/applications";
import { useLurkingStore } from "@/stores/lurking";
import { useMessageStore } from "@/stores/message";
import { useRelationshipStore } from "@/stores/relationship";
import { MessageFlags } from "../constants";
import { MessageAccessories, type MessageAccessoriesProps } from "./MessageAccessories";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, NativeEvents: {}, proxied: (s: string) => s }));
const states = [useChannelStore, useGuildStore, useUserStore, useMessageStore, useLurkingStore, useRelationshipStore, useMemberStore];
const bot = { id: "10", username: "Sender nickname", discriminator: "0", global_name: null, bot: true, avatar: null };
const app = { id: "10", name: "Pixel Foundry", bot: { id: "10" }, storefront_available: true };
const reply: Message = { id: "100", channel_id: "8", application_id: "10", application: { id: "10", name: "Untrusted" }, type: 26,
  author: bot, timestamp: "2026-03-04T20:00:00Z", edited_timestamp: null, content: "Premium required", tts: false, pinned: false,
  mentions: [], embeds: [], attachments: [], mention_roles: [], mention_everyone: false };
async function ready(overrides: Partial<Message> = {}, record: object = app) {
  const user = { id: "1", username: "Nova", nsfw_allowed: true };
  emit("READY", { user, users: [bot], session_id: "session", auth_session_id_hash: "account", guilds: [],
    user_settings: { textAndImages: { renderEmbeds: false } }, private_channels: [{ id: "8", type: 1, recipient_ids: [bot.id] }],
    cached_messages: { "8": [{ ...reply, ...overrides }] } });
  request.mockResolvedValueOnce({ status: 200, body: [record] });
  await loadApplication("10", true);
  const message = getMessage("8", "100");
  assert(message);
  return message;
}
function render(message: Message, props: Partial<MessageAccessoriesProps> = {}) {
  for (const store of states) Object.assign(store.getInitialState(), store.getState());
  const channel = getChannel("8");
  assert(channel);
  return renderToStaticMarkup(<MessageAccessories channel={channel} message={message} spoilerEmbeds={false} onStickerMenu={vi.fn()} {...props} />);
}
afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
  for (const store of states) Object.assign(store.getInitialState(), store.getState());
});

test("a premium-required command uses the public app name even with embeds disabled and never starts checkout", async () => {
  const message = await ready({ flags: MessageFlags.SUPPRESS_EMBEDS });
  const html = render(message);
  expect(html).toContain("Pixel Foundry Store");
  expect(html).not.toContain("Untrusted");
  expect(html).not.toContain("Subscribe");
  expect(request).toHaveBeenCalledExactlyOnceWith("GET", "/applications/public", { application_ids: ["10"] }, undefined);
  expect(render(message, { isEditing: true })).not.toContain("Pixel Foundry Store");
  expect(render(message, { preview: true })).not.toContain("Pixel Foundry Store");
  expect(render(message, { forwarded: message })).not.toContain("Pixel Foundry Store");
});

test("only a current ephemeral reply can open the store; dismissal or login replacement removes the action", async () => {
  const message = await ready();
  emit("MESSAGE_CREATE", { ...reply, id: "101", flags: MessageFlags.EPHEMERAL });
  const ephemeral = getMessage("8", "101");
  assert(ephemeral);
  expect(render(ephemeral)).toContain("Pixel Foundry Store");
  emit("MESSAGE_DELETE", { id: "101", channel_id: "8" });
  expect(render(ephemeral)).not.toContain("Pixel Foundry Store");
  await ready();
  expect(render(message)).not.toContain("Pixel Foundry Store");
});

test("ordinary messages, conflicting identities and unavailable stores cannot advertise a different app", async () => {
  for (const extra of [{ type: 20 }, { application_id: undefined }, { application: { id: "11" } }, { webhook_id: "11" },
    { author: { ...bot, bot: false } }, { author: { ...bot, id: "11" } }, { guild_id: "40" }]) {
    expect(render(await ready(extra))).not.toContain("Pixel Foundry Store");
  }
  expect(render(await ready({}, { ...app, storefront_available: false }))).not.toContain("Pixel Foundry Store");
  const message = await ready();
  emit("RELATIONSHIP_ADD", { id: "10", type: 2, user: bot });
  expect(render(message)).not.toContain("Pixel Foundry Store");
});
