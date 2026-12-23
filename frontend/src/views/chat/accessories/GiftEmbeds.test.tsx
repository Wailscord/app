import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import { emit, getChannel, getMessage, useChannelStore, useGuildStore, useUserStore } from "@/stores";
import { useLurkingStore } from "@/stores/lurking";
import { useMessageStore } from "@/stores/message";
import { select, useSelectedChannelStore } from "@/stores/selected";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { MessageFlags } from "../constants";
import { MessageAccessories, type MessageAccessoriesProps } from "./MessageAccessories";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, AppService: {}, NativeEvents: {}, proxied: (s: string) => s }));
const stores = [useUserStore, useGuildStore, useChannelStore, useLurkingStore, useMessageStore, useSelectedChannelStore];
const code = "ChatGift0001";
const url = `https://discord.gift/${code}`;
const author = { id: "2", username: "nova", global_name: "Nova", discriminator: "0", avatar: null };
const raw = { id: "900", type: 41, content: "Party", channel_id: "21", author, edited_timestamp: null, timestamp: "2026-03-04T20:00:00Z",
  mentions: [], embeds: [{ type: "gift", url, title: "Untrusted free reward", description: "See http://example.test/" }], attachments: [] };
function ready(flags = 0) {
  emit("READY", { user: { ...author, id: "1", verified: true }, users: [author], auth_session_id_hash: "account", session_id: "gateway",
    guilds: [], cached_messages: { "21": [{ ...raw, flags }] }, private_channels: [{ id: "21", type: 1, recipient_ids: ["2"] }] });
  select(null, "21");
}
function render(props: Partial<MessageAccessoriesProps> = {}) {
  const channel = getChannel("21"), message = getMessage("21", "900");
  assert(channel && message);
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
  return renderToStaticMarkup(<MessageAccessories channel={channel} message={message} spoilerEmbeds={false}
    gifts={{ codes: [code], spoiler: false }} onStickerMenu={vi.fn()} {...props} />);
}
afterEach(() => {
  emit("LOGOUT", null);
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
});

test("only the selected authorized message may mount a gift reader and the embedded URL never makes a generic preview", () => {
  ready();
  const card = render();
  expect(card).toContain("chatGiftSkeleton");
  expect(card).not.toContain(code);
  expect(card).not.toContain("Untrusted");
  for (const output of [render({ preview: true }), render({ isEditing: true }), render({ forwarded: getMessage("21", "900") }),
    render({ gifts: { codes: [code], spoiler: true } })]) {
    expect(output).not.toContain("chatGiftSkeleton");
    expect(output).not.toContain("Untrusted");
  }
  expect(render({ gifts: { codes: [code], spoiler: true } })).toContain("spoilerWarning");
  select(null, "22");
  expect(render()).not.toContain("chatGiftSkeleton");
  select(null, "21");
  emit("RELATIONSHIP_ADD", { type: 2, id: author.id, user: author });
  expect(render()).not.toContain("chatGiftSkeleton");
});

test.each([MessageFlags.SUPPRESS_EMBEDS, MessageFlags.EPHEMERAL, MessageFlags.IS_COMPONENTS_V2])("gift lookup excluded for message flags %i", (flags) => {
  ready(flags);
  expect(render()).not.toContain("chatGiftSkeleton");
});

test("turning on streamer privacy synchronously hides even an otherwise readable card", () => {
  ready();
  const before = useStreamerMode.getState();
  try {
    useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
    expect(render()).not.toContain("chatGiftSkeleton");
  } finally { useStreamerMode.setState(before, true); }
});
