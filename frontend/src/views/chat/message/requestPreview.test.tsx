import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import type { Channel, Message } from "@/discord/types";
import { image, replyTo, Writer } from "@/platform/mock/fixtures/kit";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit, getChannel } from "@/stores";
import { interactionAccess } from "@/stores/actions/chat";
import { reactionAccess } from "@/stores/actions/reactions";
import { resolveMessageRequest } from "@/stores/actions/requests";
import { MessagePreview } from "../MessagePreview";
import { MessageFlags } from "../constants";
import { canPinMessage } from "./actions";
import { canForward } from "./forwarding";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, NativeEvents: {}, proxied: (s: string) => s }));
const dm = { id: "10", type: 1, recipient_ids: [U.cleo.id], is_message_request: true };
const writer = new Writer(dm.id, null);
const content = "**[Read more](https://example.invalid/real)**\n- <:hello:123456789012345678>\n- https://example.invalid/plain";
const media = writer.say(1, "cleo", content, {
  attachments: [image("protected-map.png", 640, 480)],
  embeds: [{ type: "rich", title: "private title", description: "private description" }],
  sticker_items: [{ id: "23", name: "secret sticker", format_type: 1 }],
  components: [{ type: 10, content: "interactive text" }],
});
function ready(status: number | null = 2, defaults = 4, extra: Partial<Channel> = {}) {
  emit("READY", { user: { ...ME, age_verification_status: status }, guilds: [], users: [U.cleo],
    regional_feature_config: { teen_by_default_settings: defaults }, private_channels: [{ ...dm, ...extra }] });
  const channel = getChannel(dm.id);
  assert(channel);
  return channel;
}
function render(channel: Channel, message: Message = media, rich = true) {
  return renderToStaticMarkup(<MessagePreview message={message} channel={channel} rich={rich} />);
}
afterEach(() => { emit("LOGOUT", null); request.mockReset(); });

test.each([true, false])("request previews show real destinations, never link targets, media URLs or app actions (rich=%s)", (rich) => {
  const channel = ready();
  const html = render(channel, media, rich);
  expect(html).toContain('<code class="inline">https://example.invalid/real</code>');
  expect(html).toContain('<code class="inline">https://example.invalid/plain</code>');
  expect(html).toContain(":hello:");
  expect(html).not.toMatch(/Read more|<a\b|123456789012345678|protected-map|private title|private description|secret sticker|interactive text/);
  expect(html.match(/Image attachment/g)).toHaveLength(3);
  expect(html.match(/Media is hidden until the DM is accepted/g)).toHaveLength(1);
  const text = render(channel, writer.say(1, "cleo", "hello"), rich);
  expect(text).toContain("hello");
  expect(text).not.toContain("Media is hidden");
});

test.each([true, false])("forwarded and replied-to content stays restricted without duplicate cards (rich=%s)", (rich) => {
  const channel = ready(null);
  const forward = writer.say(1, "cleo", "", { message_reference: { type: 1 }, flags: MessageFlags.HAS_SNAPSHOT,
    message_snapshots: [{ message: { content, attachments: media.attachments } }] });
  const html = render(channel, forward, rich);
  expect(html.match(/Image attachment/g)).toHaveLength(1);
  expect(html).toContain("https://example.invalid/real");
  expect(html).not.toMatch(/<a\b|protected-map|123456789012345678/);
  const reply = render(channel, writer.say(1, "cleo", "look", replyTo(forward)), rich);
  expect(reply).toContain(":hello:");
  expect(reply).not.toMatch(/<a\b|protected-map|123456789012345678/);
});

test("only successful consent restores media and actions, including in an already open preview", async () => {
  const channel = ready(5);
  expect(canForward(media)).toBe(false);
  expect(canPinMessage(media)).toBe(false);
  expect(interactionAccess(media)).toBeNull();
  expect(reactionAccess(media)).toBeNull();
  request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(resolveMessageRequest(dm.id, "accept")).rejects.toThrow("Denied");
  expect(render(channel)).not.toContain("protected-map");
  request.mockResolvedValueOnce({ status: 204, body: null });
  expect(await resolveMessageRequest(dm.id, "accept")).toBe(true);
  const html = render(channel);
  expect(html).toContain("protected-map");
  expect(html).toContain('href="https://example.invalid/real"');
  expect(html).toContain("123456789012345678");
  expect(canForward(media)).toBe(true);
  expect(canPinMessage(media)).toBe(true);
  expect(reactionAccess(media)).toBe("create");
});

test("adult statuses, other regional bits, spam and ordinary DMs do not inherit the Inbox gate", () => {
  for (const [status, mask, extra] of [[3, 4, {}], [4, 4, {}], [2, 16, {}], [1, 4, { is_message_request: false }],
    [2, 4, { is_spam: true }], [5, 4, { flags: 32 }]] as const) {
    const html = render(ready(status, mask, extra));
    expect(html).toContain('href="https://example.invalid/real"');
    expect(html).not.toContain("Media is hidden");
  }
});
