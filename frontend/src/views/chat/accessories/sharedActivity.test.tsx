import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import { emit, getChannel, getMessage, useChannelStore, useGuildStore, useMemberStore, useUserStore } from "@/stores";
import { useLurkingStore } from "@/stores/lurking";
import { useMessageStore } from "@/stores/message";
import { useRelationshipStore } from "@/stores/relationship";
import { select, useSelectedChannelStore } from "@/stores/selected";
import { useUserSettingsStore } from "@/stores/userSettings";
import { idFromTimestamp } from "@/utils/snowflake";
import { AttachmentFlags, MessageFlags } from "../constants";
import { MessageAccessories, type MessageAccessoriesProps } from "./MessageAccessories";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, NativeEvents: {}, proxied: (s: string) => s }));
const stores = [useUserStore, useGuildStore, useMemberStore, useChannelStore, useLurkingStore, useMessageStore,
  useRelationshipStore, useSelectedChannelStore, useUserSettingsStore];
const sender = { id: "2", username: "Sender", avatar: null, discriminator: "0" };
const author = { ...sender, id: "3", username: "Bryn" };
const companion = { ...sender, id: "4", username: "Wren" };
const game = { content_type: 1, extra: { game_name: "Harbour", application_id: "77" } };
const media = { title: "First movement", provider: 1, external_id: "0123456789ABCDEFGHIJKL", image_url: "https://bad.invalid/art" };
const artist = { name: "Quartet", external_id: "0123456789ABCDEFGHIJKM" };
const watch = { application_id: "981509069309354054", media_title: "Moon", media_subtitle: "A tale", media_assets_large_text: "Season 1, Episode 2" };

function ready(fields: Record<string, unknown>, flags = 0, embedFlags = 32) {
  const entry = { id: idFromTimestamp(Date.now() - 3_600_000), author_type: 1, author_id: author.id,
    participants: [author.id, companion.id], traits: [], ...fields };
  const message = { id: "900", type: 0, content: "", channel_id: "21", author: sender, edited_timestamp: null, flags,
    timestamp: "2026-03-04T20:00:00Z", mentions: [], attachments: [], embeds: [{ type: "rich", flags: embedFlags, title: "Fallback" }],
    components: [{ type: 16, id: 1, content_inventory_entry: entry }] };
  emit("READY", { user: { ...sender, id: "1" }, users: [author, sender, companion], guilds: [], session_id: "gateway",
    auth_session_id_hash: "account", cached_messages: { "21": [message] }, private_channels: [{ id: "21", type: 1, recipient_ids: [sender.id] }] });
  select(null, "21");
}

function render(overrides: Partial<MessageAccessoriesProps> = {}) {
  const channel = getChannel("21"), message = getMessage("21", "900");
  assert(channel && message);
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
  return renderToStaticMarkup(<MessageAccessories channel={channel} message={message} spoilerEmbeds={false} onStickerMenu={vi.fn()} {...overrides} />);
}

afterEach(() => {
  emit("LOGOUT", null);
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
  request.mockReset();
});

test("component 16 credits the activity participants rather than the sender, replacing only the flagged fallback", () => {
  ready({ ...game, traits: [{ type: 1, first_time: true }] });
  const html = render();
  expect(html).toContain("Harbour");
  expect(html).toContain("New Player");
  expect(html).toContain("Bryn");
  expect(html).toContain("Wren");
  expect(html).not.toContain("Sender");
  expect(html).not.toContain("Fallback");
  ready({ ...game, content_type: 3, traits: [{ type: 2, duration_seconds: 7200 }] }, 0, 0);
  expect(render()).toContain("2h this week");
  expect(render()).toContain("Fallback");
});

test("a launched activity changes from an elapsed timer to history at expiry", () => {
  const entry = { content_type: 8, extra: { application_id: "99", activity_name: "Chess" }, traits: [{ type: 3, is_live: true }] };
  ready(entry);
  expect(render()).toContain("Chess");
  expect(render()).not.toContain("1 hour ago");
  ready({ ...entry, expires_at: "2020-01-01T00:00:00Z" });
  expect(render()).toContain("1 hour ago");
});

test("a watch includes the subtitle and episode but never offers another origin as Crunchyroll", () => {
  ready({ content_type: 2, extra: { ...watch, url: "https://www.crunchyroll.com/watch/1" } });
  expect(render()).toContain("Moon, open crunchyroll");
  expect(render()).toContain("A tale");
  expect(render()).toContain("S1E2");
  ready({ content_type: 2, extra: { ...watch, url: "https://www.crunchyroll.com.bad.invalid/watch/1" } });
  expect(render()).not.toContain("open crunchyroll");
});

test("Spotify sessions share the first track or episode, and top artists retain their weekly count", () => {
  ready({ content_type: 5, extra: { entries: [{ media: { ...media, artists: [artist] } }, { media: { ...media, title: "Private track" } }] } });
  const html = render();
  expect(html).toContain("First movement, open spotify");
  expect(html).toContain("Quartet, open spotify");
  expect(html).not.toContain("Private track");
  expect(html).not.toContain("bad.invalid");
  ready({ content_type: 5, extra: { entries: [{ media: { ...media, media_type: 2, parent_title: "Sonatas", external_parent_id: artist.external_id } }] } });
  expect(render()).toContain("Sonatas, open spotify");
  ready({ content_type: 6, extra: { artist, media }, traits: [{ type: 12, count: 15 }] });
  expect(render()).toContain("15 tracks this week");
  expect(request).not.toHaveBeenCalled();
});

test("malformed entries and unsupported types keep the legacy embed without inventing interaction targets", () => {
  for (const bad of [{ id: "x" }, { content_type: 4 }, { author_id: "9" }, { participants: [{}] }, { traits: [null] },
    { expires_at: "invalid" }, { extra: null }, { extra: { application_id: "../1", game_name: "Harbour" } },
    { content_type: 5, extra: { entries: [] } }, { content_type: 5, extra: { entries: [{ media: { ...media, artists: [null] } }] } },
    { content_type: 6, extra: { artist: { name: {} }, media } }]) {
    ready({ ...game, ...bad });
    const html = render();
    expect(html).not.toContain("Activity Card");
    expect(html).toContain("Fallback");
  }
});

test("activity details stay hidden for spoilers, restricted participants, stale messages and other channels", () => {
  ready(game);
  const original = getMessage("21", "900");
  assert(original);
  for (const props of [{ spoilerEmbeds: true }, { preview: true }, { forwarded: original }, { isEditing: true }]) {
    expect(render(props)).not.toContain("Harbour");
  }
  select(null, "22");
  expect(render()).not.toContain("Harbour");
  select(null, "21");
  emit("MESSAGE_UPDATE", { channel_id: "21", id: "900", content: "edited" });
  expect(render({ message: original })).not.toContain("Harbour");
  emit("RELATIONSHIP_ADD", { type: 2, id: companion.id, user: companion });
  expect(render()).not.toContain("Wren");
  emit("RELATIONSHIP_ADD", { type: 2, id: author.id, user: author });
  expect(render()).not.toContain("Harbour");
  ready(game, 0, 32 | AttachmentFlags.CONTAINS_GORE_CONTENT);
  expect(render()).toContain("sensitiveWarning");
  expect(render()).not.toContain("Harbour");
  ready(game, MessageFlags.SUPPRESS_EMBEDS);
  expect(render()).not.toContain("Harbour");
});
