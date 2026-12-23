import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ActivityBookmark } from "@/discord/mainActivity";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { parseMessage } from "@/markdown";
import { emit, useChannelStore, useGuildStore, useMemberStore, useUserStore } from "@/stores";
import type * as Stores from "@/stores";
import type { EmbeddedDirectoryApplication } from "@/stores/appDirectoryEmbed";
import { loadApplication } from "@/stores/applications";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useLurkingStore } from "@/stores/lurking";
import { usePresenceStore } from "@/stores/presence";
import { idFromTimestamp } from "@/utils/snowflake";
import { Permissions } from "@/utils/permissions";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { MessageFlags } from "../constants";
import { messageLinks } from "../message/markup";
import { MessageAccessories } from "./MessageAccessories";
import { inviteDeadline, supersededUntil } from "./gameInvite";

const state = vi.hoisted(() => ({
  visible: true, request: vi.fn(), lookup: vi.fn(), launch: vi.fn(), activity: vi.fn(), history: vi.fn(), invite: vi.fn(),
}));
vi.mock("@/stores/messageInvites", () => ({ useMessageInvite: state.invite, useMessageInviteError: () => undefined, getMessageInvite: state.invite,
  isCurrentMessageInvite: (invite: unknown) => invite === state.invite() }));
vi.mock("@/stores/activityInventory", () => ({ useActivityHistory: state.history }));
vi.mock("@/stores/activityLinks", () => ({ useActivityLink: state.activity }));
vi.mock("@/views/composer/appLauncher", () => ({ useAppLauncher: () => state.launch }));
vi.mock("@/platform/native", () => ({ DiscordService: { request: state.request }, proxied: (url: string) => url }));
vi.mock("@/stores/appDirectoryEmbed", () => ({ useDirectoryEmbed: state.lookup }));
vi.mock("@/stores", async (load) => {
  const stores = await load<typeof Stores>();
  return { ...stores, useUserSetting: (setting: unknown) => setting === stores.renderSpoilers ? "ON_CLICK" : state.visible };
});

const app: EmbeddedDirectoryApplication = {
  id: "10", name: "Tuner", icon: "tuner", is_discoverable: true, categories: [{ id: 1, name: "Music" }],
  bot: { id: "10", banner: "record" }, directory_entry: { guild_count: 6000 },
  integration_types_config: { 0: { oauth2_install_params: { scopes: ["bot"] } } },
};
const base = "https://discord.com/discovery/applications/";
const message: Message = {
  id: "100", channel_id: "8", content: base + app.id, type: 0, timestamp: "2026-12-01T10:00:00Z", edited_timestamp: null,
  author: { id: "3", username: "Sender", global_name: null, avatar: null, discriminator: "0" }, tts: false, pinned: false,
  mentions: [], mention_roles: [], mention_everyone: false, embeds: [], attachments: [],
};
function render({ flags = 0, spoiler = false, nsfw = false, dm = false } = {}, bookmark?: ActivityBookmark) {
  const channel: Channel = dm ? { id: "8", type: ChannelType.DM } : { id: "8", type: ChannelType.GUILD_TEXT, guild_id: "9", nsfw };
  return renderToStaticMarkup(<MessageAccessories message={{ ...message, flags }} channel={channel} appLinks={[{ id: app.id, bookmark }]}
    spoilerEmbeds={spoiler} onStickerMenu={vi.fn()} />);
}

beforeEach(() => {
  state.visible = true;
  state.invite.mockReset();
  state.activity.mockReset();
  state.history.mockReset().mockReturnValue({ friends: [], trending: false });
  state.request.mockReset().mockResolvedValue({ status: 200, body: [app] });
  state.lookup.mockReset().mockImplementation((id?: string) => ({ application: id ? app : undefined }));
  emit("READY", { user: { id: "1" }, guilds: [], session_id: "session", auth_session_id_hash: "account" });
  for (const store of [useUserStore, useLurkingStore]) Object.assign(store.getInitialState(), store.getState());
});
afterEach(() => emit("LOGOUT", null));

test("game invitations use live channel participants, not message participants or old launch IDs", async () => {
  const channel: Channel = { id: "8", type: ChannelType.DM, recipient_ids: ["3"] };
  emit("READY", { user: { id: "1", username: "Player" }, users: [message.author], guilds: [], session_id: "session",
    private_channels: [channel], auth_session_id_hash: "account" });
  state.request.mockResolvedValueOnce({ status: 200, body: [{ ...app, embedded_surfaces: [0], flags_new: "512" }] });
  await loadApplication(app.id);
  const invite = { ...message, content: "", application: { id: app.id }, activity_instance: { id: "old", participants: ["untrusted"] } };
  const display = (row: Message, forwarded = false) => renderToStaticMarkup(<MessageAccessories message={row} channel={channel}
    forwarded={forwarded ? message : undefined} spoilerEmbeds={false} onStickerMenu={vi.fn()} />);
  expect(display(invite)).toContain("Game ended. Start a new one?");
  expect(display({ ...invite, activity_instance: undefined })).not.toContain("Game Invitation");
  expect(display({ ...invite, application_id: "999" })).not.toContain("Game Invitation");
  expect(display({ ...invite, channel_id: "999" })).not.toContain("Game Invitation");
  expect(display(invite, true)).not.toContain("Game Invitation");
  const live = { application_id: app.id, launch_id: "9", composite_instance_id: "pc:8:9",
    location: { id: "8", kind: "pc", channel_id: "8" }, participants: [{ user_id: "3", session_id: "other" }] };
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", live);
  const html = display(invite);
  expect(html).toContain("Game Invitation");
  expect(html).toContain("1 Playing");
  expect(html).toContain("Join");
  expect(html).not.toContain("untrusted");
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...live, participants: [...live.participants, { user_id: "1", session_id: "session" }] });
  expect(display(invite)).toContain("Joined");
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...live, participants: [] });
  expect(display(invite)).toContain("Game ended. Start a new one?");
  state.visible = false;
  expect(display(invite)).not.toContain("Game Invitation");
});

const game = { name: "Tuner", application_id: app.id, type: 0, flags: 256, session_id: "player",
  details: "Racing", party: { id: "live", size: [2, 4] as [number, number] } };
const gameMessage = (at: number, party = "live"): Message => ({
  ...message, id: idFromTimestamp(at), content: "", application: { id: app.id, name: "Untrusted" },
  activity: { type: 1, party_id: party, name_override: "Time Trial", icon_override: "https://bad.invalid/x" },
});

test("only a matching JOIN among the next 25 messages suppresses an expired invite until its own expiry", () => {
  const at = Date.UTC(2026, 9, 10), old = gameMessage(at, "old"), live = gameMessage(at + 100);
  expect(inviteDeadline(old, game)).toBe(0);
  expect(inviteDeadline(live, { ...game, application_id: "11" })).toBe(0);
  const deadline = at + 100 + 7_200_001;
  expect(inviteDeadline(live, game)).toBe(deadline);
  const middle = Array.from({ length: 24 }, (_, i) => gameMessage(at + i + 1, "old"));
  expect(supersededUntil(old, game, [old, ...middle, live])).toBe(deadline);
  expect(supersededUntil(old, game, [old, ...middle, gameMessage(at + 26, "old"), live])).toBe(0);
  expect(supersededUntil(old, game, [old, { ...live, activity: { type: 5 } }, { ...live, application: { id: "11" } }])).toBe(0);
  expect(supersededUntil(old, game, [old, live, gameMessage(at + 300)])).toBe(deadline + 200);
});

async function gameChat({ restricted = false, frame = true } = {}) {
  const channel: Channel = { id: "8", type: ChannelType.DM, recipient_ids: ["3"] };
  emit("READY", { user: { id: "1", username: "Player" }, users: [message.author], guilds: [], session_id: "session",
    private_channels: [channel], auth_session_id_hash: "account" });
  for (const store of [useUserStore, useLurkingStore, useChannelStore, usePresenceStore, useEmbeddedActivitiesStore]) Object.assign(store.getInitialState(), store.getState());
  state.request.mockResolvedValueOnce({ status: 200, body: [{ ...app, embedded_surfaces: [0], flags_new: frame ? "512" : "0",
    content_classification: { developer_age_restricted: restricted } }] });
  await loadApplication(app.id, true);
  emit("PRESENCE_UPDATE", { user: { id: "3" }, status: "online", activities: [game] });
  return (row: Message, forwarded = false) => renderToStaticMarkup(<MessageAccessories message={row} channel={channel}
    forwarded={forwarded ? message : undefined} spoilerEmbeds={false} onStickerMenu={vi.fn()} />);
}

test("Watch invitations require the matching public viewing party, never a stream or a game join", async () => {
  const display = await gameChat();
  const watch = { ...game, type: 3, flags: 16, details: "Animation festival", url: "https://bad.invalid/watch" };
  const update = (activity: typeof watch) => emit("PRESENCE_UPDATE", { user: message.author, status: "online", activities: [activity] });
  const row = { ...gameMessage(Date.now()), activity: { type: 4, party_id: "live", name_override: "Bad name", icon_override: "made-up" } };
  expect(display(row)).toContain("This invite has expired");
  update(watch);
  const html = display(row);
  expect(html).toContain("Invite to Watch Tuner");
  expect(html).toContain("Animation festival");
  expect(html).toContain("Open Discord");
  expect(html).not.toMatch(/Bad name|Untrusted|made-up|bad\.invalid|>Join<|Cloud Play|Launch Game/);
  expect(display({ ...row, activity: { type: 4 } })).toContain("Open Discord");
  expect(display({ ...row, id: idFromTimestamp(Date.now() - 7_200_001) })).toContain("This invite has expired");
  expect(display({ ...row, activity: { type: 4, party_id: "other" } })).not.toContain("Animation festival");
  expect(display(row, true)).not.toContain("Invite to Watch");
  for (const change of [{ webhook_id: "4" }, { flags: MessageFlags.SUPPRESS_EMBEDS }, { flags: MessageFlags.EPHEMERAL },
    { flags: MessageFlags.HIDDEN_SUSPENDED_USER }, { flags: MessageFlags.LOADING },
    { application_id: "11" }, { channel_id: "9" }, { guild_id: "10" }, { application: undefined }]) {
    expect(display({ ...row, ...change })).not.toContain("Invite to Watch");
  }
  for (const change of [{ flags: 0 }, { flags: 272 }, { type: 1 }, { type: 2 }, { platform: "embedded" }, { application_id: "11" }]) {
    update({ ...watch, ...change });
    expect(display(row)).not.toMatch(/Animation festival|Open Discord|>Join</);
  }
  update(watch);
  emit("SESSIONS_REPLACE", [{ active: true, status: "online", activities: [watch] }]);
  expect(display(row)).not.toContain("Open Discord");
  state.visible = false;
  expect(display(row)).not.toContain("Invite to Watch");
});

test("Spotify invitations follow the author's current track but not a replacement party or a pasted application", async () => {
  const display = await gameChat();
  const playing = { type: 2, name: "Spotify", party: { id: "spotify:3" }, flags: 48, sync_id: "6kkwzB6hXLIONkEk9JciA6",
    details: "First song", state: "Quartet", assets: { large_image: "spotify:abc123" } };
  const update = (activity: typeof playing) => emit("PRESENCE_UPDATE", { user: message.author, status: "online", activities: [activity] });
  const now = Date.now();
  const row = { ...message, content: "", id: idFromTimestamp(now), activity: { type: 3, party_id: playing.party.id,
    name_override: "Untrusted", icon_override: "https://bad.invalid/x" } };
  expect(display(row)).toContain("The listening party is over!");
  update(playing);
  const album = display(row);
  expect(album).toContain("Invite to Listen Along on Spotify");
  expect(album).toContain("First song");
  expect(album).toContain("1 Listening");
  expect(album).toContain("https://i.scdn.co/image/abc123");
  expect(album).toContain(">Join<");
  expect(album).not.toMatch(/Untrusted|bad\.invalid/);
  update({ ...playing, details: "Second song" });
  expect(display(row)).toContain("Second song");
  expect(display(row, true)).not.toContain("spotifyInvite");
  expect(display({ ...row, application: { id: app.id } })).not.toContain("spotifyInvite");
  expect(display({ ...row, channel_id: "9" })).not.toContain("spotifyInvite");
  expect(display({ ...row, flags: MessageFlags.SUPPRESS_EMBEDS })).not.toContain("spotifyInvite");
  expect(display({ ...row, id: idFromTimestamp(now - 7_200_001) })).toContain("The listening party is over!");
  update({ ...playing, party: { id: "spotify:4" } });
  expect(display(row)).not.toContain("First song");
  expect(display(row)).toContain("The listening party is over!");
  update({ ...playing, sync_id: "track/../../bad" });
  expect(display(row)).not.toContain(">Join<");
  state.visible = false;
  expect(display(row)).not.toContain("spotifyInvite");
});

test("party invitations require a participating author on the right session, never start a replacement room and expire by snowflake", async () => {
  const display = await gameChat({ frame: false });
  const now = Date.now(), row = gameMessage(now);
  const initial = display(row);
  expect(initial).toContain("Time Trial");
  expect(initial).toContain("Racing");
  expect(initial).toContain("2/4 Playing");
  expect(initial).toContain('alt="Sender"');
  expect(initial).not.toMatch(/bad\.invalid|Untrusted|>Join</);
  const room = { application_id: app.id, launch_id: "9", composite_instance_id: "pc:8:9",
    location: { id: "8", kind: "pc", channel_id: "8" }, participants: [{ user_id: "3", session_id: "other" }] };
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", room);
  expect(display(row)).not.toContain(">Join<");
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...room, participants: [{ user_id: "3", session_id: "player" }] });
  expect(display(row)).toContain(">Join<");
  emit("PRESENCE_UPDATE", { user: { id: "3" }, status: "online", activities: [{ ...game, party: { id: "live", size: [4, 4] } }] });
  expect(display(row)).not.toContain(">Join<");
  emit("SESSIONS_REPLACE", [{ status: "online", activities: [game] }]);
  expect(display(row)).toContain("Joined");
  expect(display(gameMessage(now - 7_200_001))).toContain("This invite has expired");
  emit("PRESENCE_UPDATE", { user: { id: "3" }, status: "online", activities: [{ ...game, party: { id: "new" } }] });
  expect(display(row)).toContain("This invite has expired");
  expect(display(row)).not.toContain("Racing");
  expect(display(row, true)).not.toContain("Time Trial");
  expect(display({ ...row, channel_id: "9" })).not.toContain("Time Trial");
  expect(display({ ...row, application_id: "99" })).not.toContain("Time Trial");
  expect(display({ ...row, flags: MessageFlags.SUPPRESS_EMBEDS })).not.toContain("Time Trial");
  state.visible = false;
  expect(display(row)).not.toContain("Time Trial");
});

test("an app with a frame of its own can be joined without a shared activity in the chat", async () => {
  const display = await gameChat();
  const row = gameMessage(Date.now());
  expect(display(row)).toContain(">Join<");
  expect(display({ ...row, author: { ...message.author, id: "1" } })).not.toContain(">Join<");
  emit("PRESENCE_UPDATE", { user: { id: "3" }, status: "online", activities: [{ ...game, party: { id: "live", size: [4, 4] } }] });
  expect(display(row)).not.toContain(">Join<");
});

test("Ask to Join follows our own joinable party for incoming requests and the peer's party for outgoing DMs", async () => {
  const display = await gameChat();
  const row = { ...gameMessage(Date.now()), activity: { type: 5, party_id: "live" } };
  expect(display(row)).toContain("This invite has expired");
  const outgoing = display({ ...row, author: { ...message.author, id: "1" } });
  expect(outgoing).toContain("You are asking to join");
  expect(outgoing).toContain("Sender");
  expect(outgoing).not.toContain("Invite to Join");
  const presence = (flags: number, size: number[]) => {
    emit("SESSIONS_REPLACE", [{ status: "online", activities: [{ ...game, flags, party: { id: "live", size } }] }]);
    return display(row);
  };
  const incoming = presence(2, [1, 4]);
  expect(incoming).toContain("Ask to Join");
  expect(incoming).toContain("is asking to join your");
  expect(incoming).toContain("Invite to Join");
  expect(incoming).not.toMatch(/Racing|[0-9] Playing|>Join</);
  expect(presence(0, [1, 4])).not.toContain("Invite to Join");
  expect(presence(2, [4, 4])).not.toContain("Invite to Join");
  expect(presence(2, [1, 0])).toContain("Invite to Join");
  expect(presence(2, [-1, 4])).not.toContain("Invite to Join");
});

test("readable channels without send rights can show a request but cannot invite the channel", async () => {
  const channel: Channel = { id: "8", type: ChannelType.GUILD_TEXT, guild_id: "9" };
  const guild = { id: "9", name: "Club", owner_id: "2", joined_at: "2026-01-01T00:00:00Z", channels: [channel],
    roles: [{ id: "9", permissions: String(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY) }],
    members: [{ user_id: "1", roles: [] }, { user_id: "3", roles: [] }] };
  emit("READY", { user: { id: "1" }, users: [message.author], guilds: [guild], session_id: "session", auth_session_id_hash: "account",
    sessions: [{ active: true, status: "online", activities: [{ ...game, flags: 2 }] }] });
  for (const store of [useChannelStore, useGuildStore, useMemberStore, useUserStore, useLurkingStore, usePresenceStore, useEmbeddedActivitiesStore]) {
    Object.assign(store.getInitialState(), store.getState());
  }
  await loadApplication(app.id, true);
  const row = { ...gameMessage(Date.now()), activity: { type: 5, party_id: "live" } };
  const display = (invite: Message) => renderToStaticMarkup(<MessageAccessories message={invite} channel={channel}
    spoilerEmbeds={false} onStickerMenu={vi.fn()} />);
  expect(display(row)).toContain("is asking to join your");
  expect(display(row)).not.toContain("Invite to Join");
  expect(display({ ...row, author: { ...row.author, id: "1" } })).toContain("You are asking to join a ");
});

test("stream requests show public game metadata and expire at ten minutes without enabling capture through a snapshot", async () => {
  const display = await gameChat();
  const row = { ...gameMessage(Date.now()), activity: { type: 6, name_override: "spoof" } };
  const html = display(row);
  expect(html).toContain("Stream Request");
  expect(html).toContain("asked you to stream");
  expect(html).toContain("Tuner");
  expect(html).not.toMatch(/Untrusted|spoof/);
  expect(html).toContain("Not in voice channel");
  expect(display({ ...row, id: idFromTimestamp(Date.now() - 600_000) })).toContain("Request expired");
  const own = display({ ...row, author: { ...row.author, id: "1" } });
  expect(own).toContain("You asked someone to stream");
  expect(own).not.toContain("Not in voice channel");
  expect(display(row, true)).not.toContain("Stream Request");
  for (const change of [{ activity_instance: { id: "room" } }, { application_id: "13" }, { flags: MessageFlags.SUPPRESS_EMBEDS },
    { activity: { type: 4 } }, { webhook_id: "9" }, { channel_id: "2" }]) expect(display({ ...row, ...change })).not.toContain("Stream Request");
  expect(display({ ...row, application: undefined })).not.toContain("asked you to stream");
  const restricted = await gameChat({ restricted: true });
  expect(restricted(row)).toContain("appEmbedRestricted");
  expect(restricted(row)).not.toContain("Tuner");
});

test("private game metadata is gated before rendering any override or party detail", async () => {
  const display = await gameChat({ restricted: true });
  const html = display(gameMessage(Date.now()));
  expect(html).toContain("appEmbedRestricted");
  expect(html).not.toMatch(/Time Trial|Racing|Sender/);
});

test("the newest visible party wins across guilds and an unrelated application cannot populate the avatar row", async () => {
  const display = await gameChat();
  const row = gameMessage(Date.now());
  emit("PRESENCE_UPDATE", { user: { id: "3" }, guild_id: "29", status: "online", activities: [{ ...game, application_id: "11" }] });
  expect(display(row)).toContain("This invite has expired");
  emit("GUILD_DELETE", { id: "29" });
  expect(display(row)).toContain('alt="Sender"');
  emit("PRESENCE_UPDATE", { user: { id: "3" }, status: "offline", activities: [game] });
  expect(display(row)).not.toContain('alt="Sender"');
});

test("verification notification control fields never appear as an ordinary rich embed", () => {
  const html = renderToStaticMarkup(<MessageAccessories message={{ ...message, embeds: [{
    type: "age_verification_system_notification", title: "Protocol-only title", description: "Protocol-only description",
    fields: [{ name: "ctas", value: "retry,connect_to_teen" }, { name: "content_type", value: "tns_set_unconfirmed" }],
  }] }} channel={{ id: "8", type: ChannelType.DM }} spoilerEmbeds={false} onStickerMenu={vi.fn()} />);
  expect(html).not.toMatch(/Protocol-only|content_type|tns_set_unconfirmed|retry,connect_to_teen/);
});

test.each(["game-shop/10/42", "channels/10/shop", "application-directory/10/store/42", "oauth2/authorize?client_id=10"])("forwarded %s uses its own spoiler and suppression flags", (path) => {
  const channel: Channel = { id: "8", type: ChannelType.DM };
  const display = (flags = 0) => renderToStaticMarkup(<MessageAccessories channel={channel} onStickerMenu={vi.fn()} spoilerEmbeds={false}
    message={{ ...message, content: "", message_snapshots: [{ message: { content: `||https://discord.com/${path}||`, flags } }] }} />);
  expect(display()).toContain("spoilerWarning");
  expect(display(MessageFlags.SUPPRESS_EMBEDS)).not.toContain("spoilerWarning");
  expect(display(MessageFlags.IS_COMPONENTS_V2)).not.toContain("spoilerWarning");
  state.visible = false;
  expect(display()).not.toContain("spoilerWarning");
  expect(state.request).not.toHaveBeenCalled();
});

test("Server Shop previews keep unique canonical destinations, not masked labels, preview flags or redirected paths", () => {
  const link = "discord.com/channels/10/shop";
  const nodes = parseMessage([
    `${link} [item](https://ptb.${link}/20?preview=true&product_id=30)`,
    `- ||${link}/20|| https://${link}?checkout=true`,
    `- [https://${link}/21](https://example.org) <https://${link}/22>`, "- `discord.com/channels/10/shop/23`",
    `- https://bad.${link}/24 https://x@${link}/25 https://${link}/26/ https://${link}/27/extra`,
    `- https://${link}/18446744073709551616 https://${link}/28%2f29 https://${link}/30/../31`,
  ].join("\n"));
  expect(messageLinks(nodes, true)).toEqual({ serverShopLinks: [{ guildId: "10" }, { guildId: "10", productId: "20" }], spoiler: true });
  expect(messageLinks(nodes, false).serverShopLinks).toBeUndefined();
  const many = Array.from({ length: 11 }, (_, i) => `https://${link}/${i + 1}`);
  expect(messageLinks(parseMessage(many.join(" ")), true).serverShopLinks?.map((row) => row.productId))
    .toEqual(Array.from({ length: 10 }, (_, i) => String(i + 1)));
});

test("invite codes ignore target overrides, masked labels, code, lookalikes and credentials", () => {
  const nodes = parseMessage([
    "discord.gg/one, [link](https://ptb.discord.com/invite/one?channel=33&message=90)",
    "- ||discordapp.com/invite/Two||",
    "- [discord.gg/wrong](https://example.org)",
    "- `https://discord.gg/three` https://evil.discord.gg/four https://user@discord.gg/five",
    "- https://discord.gg:8000/six https://discord.gg/seven/other https://discord.com/invite/eight%2Fnine",
    `- ${base}10`,
  ].join("\n"));
  expect(messageLinks(nodes, true)).toEqual({ inviteLinks: [{ code: "one" }, { code: "Two" }], appLinks: [{ id: "10" }], spoiler: true });
  expect(messageLinks(nodes, false).inviteLinks).toBeUndefined();
  const many = Array.from({ length: 11 }, (_, i) => `https://discord.gg/code${i}`);
  expect(messageLinks(parseMessage(many.join(" ")), true).inviteLinks).toEqual(many.slice(0, 10).map((_, i) => ({ code: `code${i}` })));
});

const destination = { id: "13", type: ChannelType.GUILD_TEXT, name: "arcade" };
const activityInvite = {
  code: "orbit", type: 0, target_type: 2, target_application: { id: app.id, name: "Not trusted" },
  guild: { id: "9", name: "Stale name" }, channel: destination, target_channel_id: "8",
};
function inviteCard(flags = 0, spoiler = false) {
  const channel: Channel = { id: "8", type: ChannelType.DM };
  return renderToStaticMarkup(<MessageAccessories message={{ ...message, content: "https://discord.gg/orbit", flags }}
    channel={channel} inviteLinks={[{ code: "orbit" }]} spoilerEmbeds={spoiler} onStickerMenu={vi.fn()} />);
}

test("a forwarded friend card belongs to its inviter and tracks live friendship and DM access", () => {
  const inviter = { ...message.author, id: "7", username: "Rob", discriminator: "1234" };
  state.invite.mockReturnValue({ code: "orbit", type: 2, inviter });
  const html = inviteCard();
  expect(html).toContain("Rob#1234");
  expect(html).toContain("Add Friend");
  expect(html).not.toContain("You sent a friend link");
  emit("RELATIONSHIP_ADD", { id: inviter.id, type: 1, user: inviter });
  expect(inviteCard()).toMatch(/<button[^>]+disabled[^>]*>[^]*Send a Message/);
  emit("CHANNEL_CREATE", { id: "74", type: 1, recipient_ids: [inviter.id] });
  expect(inviteCard()).toContain("Send a Message");
  expect(inviteCard()).not.toMatch(/<button[^>]+disabled/);
  emit("RELATIONSHIP_ADD", { id: inviter.id, type: 2, user: inviter });
  expect(inviteCard()).not.toContain("Rob#1234");
  state.invite.mockReturnValue({ code: "orbit", type: 2, inviter: { ...inviter, id: "1" } });
  expect(inviteCard()).toContain("You sent a friend link");
  expect(inviteCard()).toMatch(/<button[^>]+disabled/);
  const streamer = useStreamerMode.getInitialState();
  const original = { ...streamer };
  try {
    Object.assign(streamer, { enabled: true, hidePersonalInformation: true, hideInstantInvites: false });
    expect(inviteCard()).not.toContain("Rob#1234");
  } finally { Object.assign(streamer, original); }
});

test("voice cards disclose only current joined-channel occupants and follow gateway departure", () => {
  const voice = { id: "12", name: "Cinema", type: ChannelType.GUILD_VOICE };
  const guild = { id: "9", name: "Club", owner_id: "1", joined_at: "2026-01-01T00:00:00Z",
    channels: [voice], roles: [{ id: "9", permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT) }],
    members: [{ user_id: "1", roles: [] }, { user_id: message.author.id, roles: [] }],
    voice_states: [{ user_id: message.author.id, channel_id: voice.id, session_id: "sender" }],
  };
  emit("READY", { user: { id: "1" }, users: [message.author], guilds: [guild], session_id: "session", auth_session_id_hash: "account" });
  for (const store of [useChannelStore, useGuildStore, useMemberStore, useUserStore, useLurkingStore]) Object.assign(store.getInitialState(), store.getState());
  state.invite.mockReturnValue({ code: "orbit", type: 0, guild, channel: voice });
  const html = inviteCard();
  expect(html).toContain("voiceInviteCard");
  expect(html).toContain("Join Voice");
  expect(html).toContain("Club / Cinema");
  expect(html).toContain('aria-label="Sender"');
  emit("VOICE_STATE_UPDATE", { user_id: message.author.id, guild_id: guild.id, channel_id: null, session_id: "sender" });
  expect(inviteCard()).toContain("No one is currently in voice");
  expect(inviteCard()).not.toContain('aria-label="Sender"');
});

test("unknown stream rooms offer a preview, but known ended Stage streams cannot be watched", () => {
  const stream = { code: "orbit", type: 0, target_type: 1, target_user: message.author,
    guild: { id: "9", name: "Movie club", icon: null }, channel: { id: "12", type: ChannelType.GUILD_STAGE_VOICE, name: "Stage" } };
  state.invite.mockReturnValue(stream);
  expect(inviteCard()).toContain("Invite to watch stream");
  expect(inviteCard()).toContain("Sender is live!");
  expect(inviteCard()).toContain(">Watch<");
  emit("READY", { user: { id: "1" }, users: [message.author], guilds: [{
    ...stream.guild, owner_id: "1", channels: [stream.channel], joined_at: "2026-01-01T00:00:00Z",
    roles: [{ id: "9", permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT) }],
  }], session_id: "session", auth_session_id_hash: "account" });
  for (const store of [useChannelStore, useGuildStore, useMemberStore, useUserStore, useLurkingStore]) Object.assign(store.getInitialState(), store.getState());
  expect(inviteCard()).toContain("Sender was live");
  expect(inviteCard()).toMatch(/<button[^>]+disabled[^>]*>[^]*Ended/);
});

test("guest invitations identify the voice-only grant without implying server membership", () => {
  state.invite.mockReturnValue({ code: "orbit", type: 0, flags: 1, guild: { id: "14", name: "Open voice", icon: null },
    channel: { id: "15", type: ChannelType.GUILD_VOICE, name: "Lounge" } });
  const html = inviteCard();
  expect(html).toContain("You received a guest invite to join a voice channel");
  expect(html).toContain("Guests are automatically kicked when they leave the voice channel");
  expect(html).toContain("Join Voice");
  expect(html).not.toContain("voiceInviteFace");
});

test("unrevealed, suppressed, disabled and streamer-hidden invites do not even resolve", () => {
  inviteCard(0, true);
  inviteCard(MessageFlags.SUPPRESS_EMBEDS);
  inviteCard(MessageFlags.IS_COMPONENTS_V2);
  const streamer = useStreamerMode.getInitialState();
  const original = { ...streamer };
  try {
    Object.assign(streamer, { enabled: true, hideInstantInvites: true });
    inviteCard();
  } finally { Object.assign(streamer, original); }
  state.visible = false;
  inviteCard();
  expect(state.invite).not.toHaveBeenCalled();
});

async function readyInvite(restricted = false) {
  const guild = { id: "9", name: "The club", owner_id: "2", members: [{ user_id: "1", roles: [] }], channels: [destination],
    roles: [{ id: "9", permissions: String(Permissions.VIEW_CHANNEL | Permissions.USE_EMBEDDED_ACTIVITIES) }] };
  emit("READY", { user: { id: "1", username: "Player" }, users: [message.author], guilds: [guild], session_id: "session", auth_session_id_hash: "account" });
  for (const store of [useChannelStore, useGuildStore, useMemberStore, useUserStore, useLurkingStore]) Object.assign(store.getInitialState(), store.getState());
  state.invite.mockReturnValue(activityInvite);
  state.request.mockResolvedValueOnce({ status: 200, body: [{ ...app, embedded_surfaces: [0], content_classification: { developer_age_restricted: restricted } }] });
  await loadApplication(app.id);
}

test("invite cards follow the authorized destination, not the message channel or URL hints", async () => {
  await readyInvite();
  const html = inviteCard();
  for (const text of ["Activity Invite", "Tuner", "The club", "arcade", "Play"]) expect(html).toContain(text);
  expect(html).not.toMatch(/Stale name|Not trusted/);
  const live = { application_id: app.id, launch_id: "9", composite_instance_id: "gc:13:9",
    location: { id: "13", kind: "gc", channel_id: "13", guild_id: "9" }, participants: [{ user_id: "3", session_id: "other" }] };
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", live);
  expect(inviteCard()).toContain("1 Playing");
  expect(inviteCard()).toContain("Join");
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...live, participants: [...live.participants, { user_id: "1", session_id: "session" }] });
  const joined = inviteCard();
  expect(joined).toContain("Joined");
  expect(joined).toMatch(/<button[^>]+disabled/);
  for (const change of [{ code: "other" }, { target_type: 1 }, { channel: { ...destination, type: ChannelType.GUILD_VOICE } },
    { guild: { id: "99" } }, { channel: { ...destination, id: "77" } }]) {
    state.invite.mockReturnValueOnce({ ...activityInvite, ...change });
    expect(inviteCard()).not.toContain("Activity Invite");
  }
  emit("CHANNEL_UPDATE", { ...destination, guild_id: "9", permission_overwrites: [{ id: "9", type: 0, deny: String(Permissions.VIEW_CHANNEL), allow: "0" }] });
  expect(inviteCard()).not.toContain("Activity Invite");
});

test("wrong or missing invite codes show no active action and transient failures remain hidden", () => {
  for (const [status, text] of [["pending", "Resolving Invite"], ["expired", "Ask for a new invite"], ["banned", "Looks like you"]]) {
    state.invite.mockReturnValueOnce(status);
    const html = inviteCard();
    expect(html).toContain(text);
    expect(html).not.toContain("<button");
  }
  expect(inviteCard()).not.toContain("Invite");
});

test("server invitations use attached profiles, fall back to invite counts and respect role grants", async () => {
  await readyInvite();
  const role = { id: "21", name: "Crew", position: 1, color: 20 };
  const guild = { id: "9", name: "Lounge", icon: null };
  const base = { code: "orbit", type: 0, guild, channel: destination, approximate_member_count: 42, approximate_presence_count: 7 };
  state.invite.mockReturnValue(base);
  const joined = inviteCard();
  expect(joined).toContain("42 Members");
  expect(joined).toContain("7 Online");
  expect(joined).toContain("Go to Server");
  state.invite.mockReturnValue({ ...base, roles: [role], profile: { id: "9", name: "Artists", online_count: 2, member_count: 8 } });
  const granted = inviteCard();
  for (const text of ["Artists", "8 Members", "2 Online", "Roles Granted", "Crew", "Accept"]) expect(granted).toContain(text);
  emit("GUILD_MEMBER_UPDATE", { user: { id: "1" }, guild_id: "9", roles: [role.id] });
  expect(inviteCard()).toContain("Go to Server");
  state.invite.mockReturnValue({ ...base, profile: { id: "99", name: "Redirect" } });
  expect(inviteCard()).not.toMatch(/Redirect|Go to Server|Lounge/);
});

test("a message linking to a recruiting guild uses its own bypass flag only", () => {
  const guild = { id: "122", name: "Lounge", icon: null, features: ["MEMBER_VERIFICATION_GATE_ENABLED", "MEMBER_VERIFICATION_MANUAL_APPROVAL"] };
  const invite = { code: "orbit", type: 0, guild, channel: destination };
  state.invite.mockReturnValue(invite);
  expect(inviteCard()).toContain("Apply to Join");
  state.invite.mockReturnValue({ ...invite, flags: 8 });
  expect(inviteCard()).not.toContain("Apply to Join");
  expect(inviteCard()).toContain("Join");
});

test("restricted applications never leak metadata through the invite or player pile", async () => {
  await readyInvite(true);
  const html = inviteCard();
  expect(html).toContain("This invite contains age-restricted content");
  expect(html).not.toMatch(/Tuner|Not trusted|record.png|arcade|Sender/);
});

test("coded profiles use the target, deduplicate aliases and recognize nested and bare links", () => {
  const nodes = parseMessage(`- [Music](${base}10?guild_id=1&install=true)\n- https://ptb.discord.com/application-directory/10/about\n- ||${base}11||\n\ndiscord.com/application-directory/12`);
  expect(messageLinks(nodes, true)).toEqual({ appLinks: [{ id: "10" }, { id: "11" }, { id: "12" }], spoiler: true });
  const many = Array.from({ length: 11 }, (_, i) => base + (i + 1)).join(" ");
  expect(messageLinks(parseMessage(many), true).appLinks?.map((link) => link.id)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
});

test("the first app target wins, SKUs remain distinct and no checkout hints survive", () => {
  const nodes = parseMessage([
    `${base}10 ${base}10/store?preview=true&sku=12 discord.com/application-directory/12/store/ ${base}12`,
    "- ||[view](https://ptb.discord.com/application-directory/10/store/20?buy=1&guild_id=1)||",
    `- ${base}10/store/20 ${base}10/store/21 ${base}11/store/20`,
    `- <${base}10/store/22> [${base}10/store/23](https://example.org)`,
  ].join("\n"));
  expect(messageLinks(nodes, true)).toEqual({ appLinks: [
    { id: "10" }, { id: "12", store: {} }, { id: "10", store: { skuId: "20" } },
    { id: "10", store: { skuId: "21" } }, { id: "11", store: { skuId: "20" } },
  ], spoiler: true });
  expect(messageLinks(nodes, false).appLinks).toBeUndefined();
});

test("code, lookalikes, credentials, legacy redirects and invalid IDs cannot request app previews", () => {
  const text = [`\`${base}10\``, "https://discord.com.evil.example/discovery/applications/11", "https://user@discord.com/application-directory/12",
    "https://discord.com:7777/application-directory/13", "https://discord.com/application-directory/14/premium", `${base}15/store/016`, `${base}search?q=17`,
    `${base}10/store/20/buy`, `${base}10/store/18446744073709551616`, `${base}11/store/20%2F30`,
    "https://discord.com/application-directory/20/general/?preview=true",
    `${base}018`, `${base}18446744073709551616`, "[discord.com/application-directory/19](https://example.org)"].join(" ");
  expect(messageLinks(parseMessage(text), true).appLinks).toBeUndefined();
});

const authorize = "https://discord.com/oauth2/authorize?client_id=";
test("command installation cards keep only the checked app ID and never inherit OAuth options", () => {
  const text = [`${authorize}10&permissions=8&guild_id=20&disable_guild_select=true ${base}10`,
    "- ||[install](https://canary.discord.com/oauth2/authorize?scope=applications.commands&client_id=11)||",
    `- discord.com/oauth2/authorize?client_id=12&scope= ${base}13 ${authorize}13`,
    `- ${authorize}14&scope=applications.commands%20applications.commands`].join("\n");
  const nodes = parseMessage(text);
  expect(messageLinks(nodes, true)).toEqual({ appLinks: [
    { id: "10", install: true }, { id: "11", install: true }, { id: "12", install: true }, { id: "13" }, { id: "14", install: true },
  ], spoiler: true });
  expect(messageLinks(nodes, false).appLinks).toBeUndefined();
});

test("authorization flows, mixed scopes, ambiguous input and untrusted hosts stay ordinary links", () => {
  for (const suffix of ["01", "18446744073709551616", "1&scope=bot+applications.commands", "1&scope=identify", "1&scope=applications.commands%2Bemail",
    "1&scope=applications.commands&scope=identify", "1&scope%5B%5D=bot", "1&client_id=2", "1&client_id%5B%5D=2", "1&response_type=code",
    "1&redirect_uri=https%3A%2F%2Fexample.com", "1&state=secret", "1#access_token=secret", "1&x=" + "a".repeat(1000)]) {
    expect(messageLinks(parseMessage(authorize + suffix), true).appLinks, suffix).toBeUndefined();
  }
  for (const host of ["bad.discord.com", "discord.com.example.org", "user@discord.com", "discord.com:8888", "discord.gg"]) {
    const url = authorize.replace("discord.com", host) + "10";
    expect(messageLinks(parseMessage(url), true).appLinks, host).toBeUndefined();
  }
  const nested = parseMessage(`<${authorize}10> [${authorize}11](https://example.org) ${authorize.replace("authorize", "authorized")}12`);
  expect(messageLinks(nested, true).appLinks).toBeUndefined();
});

test("install shares require an installable public app, not an eligible directory card or a known preview", async () => {
  const display = (id: string) => renderToStaticMarkup(<MessageAccessories channel={{ id: "8", type: ChannelType.DM }}
    message={message} appLinks={[{ id, install: true }]} onStickerMenu={vi.fn()} spoilerEmbeds={false} />);
  const privateApp = { ...app, is_discoverable: false };
  const load = async (record: EmbeddedDirectoryApplication) => {
    state.request.mockResolvedValueOnce({ status: 200, body: [record] });
    await loadApplication(record.id);
  };
  state.lookup.mockReturnValue({});
  await load(privateApp);
  expect(display(app.id)).toContain("Add App");
  expect(state.lookup).not.toHaveBeenCalledWith(app.id);
  expect(state.request).toHaveBeenCalledTimes(1);
  await load({ ...app, id: "11", integration_types_config: undefined });
  expect(display("11")).not.toContain(app.name);
  await load({ ...privateApp, id: "12", conjure_project_id: "77" });
  expect(display("12")).not.toContain(app.name);
  await load({ ...app, id: "13", content_classification: { developer_age_restricted: true } });
  expect(display("13")).toContain("will not be displayed.");
  expect(display("13")).not.toContain(app.name);
  await load({ ...app, id: "14" });
  expect(display("14")).toContain("Learn More");
  expect(state.request.mock.calls.every(([, path]) => path === "/applications/public")).toBe(true);
});

test("activity and directory aliases use the first target, never a later link's launch hints", () => {
  const links = parseMessage(`- [Join](https://discord.com/activities/10?custom_id=room%2B1&link_id=1-567&referrer_id=45&channel_id=82)\n- ${base}10\n- ${base}11\n- ||discord.com/activities/11?custom_id=other||\n- discord.com/activities/12`);
  expect(messageLinks(links, true)).toEqual({ appLinks: [
    { id: "10", bookmark: { customId: "room+1", linkId: "1-567", referrerId: "45", channelId: "82" } },
    { id: "11" }, { id: "12", bookmark: {} },
  ], spoiler: true });
  const bad = parseMessage("`discord.com/activities/1` https://evil.example/activities/2 https://discord.com/activities/03 https://discord.com/activities/4/5");
  expect(messageLinks(bad, true).appLinks).toBeUndefined();
});

test("bookmarks need a supported activity before any custom preview", async () => {
  await loadApplication(app.id);
  const link = { linkId: "0-123" };
  expect(render({}, link)).not.toContain("Tuner");
  expect(state.activity).not.toHaveBeenCalled();
  expect(state.lookup).not.toHaveBeenCalledWith(app.id);
});

test("an incomplete directory card cannot start a voice project in the message's DM", async () => {
  const channel = { id: "8", type: ChannelType.DM, recipient_ids: [message.author.id] };
  emit("READY", { user: { id: "1" }, users: [message.author], guilds: [], session_id: "session",
    private_channels: [channel], auth_session_id_hash: "account" });
  const mixed = { ...app, embedded_surfaces: [0, 2], flags_new: "0", conjure_project_id: "24" };
  state.request.mockResolvedValueOnce({ status: 200, body: [mixed] });
  await loadApplication(app.id, true);
  state.lookup.mockReturnValue({ application: { ...app, embedded_surfaces: [0], flags_new: "512" } });
  expect(render({ dm: true })).not.toContain(">Play<");
  expect(render({ dm: true }, { channelId: "8" })).not.toContain(">Play<");
  expect(state.request).toHaveBeenCalledOnce();
});

test("a project-only bookmark offers a launch review without looking up any server on render", async () => {
  const record = { ...app, embedded_surfaces: [1], conjure_project_id: "24", is_discoverable: false };
  state.request.mockResolvedValueOnce({ status: 200, body: [record] });
  await loadApplication(app.id, true);
  expect(render({}, { channelId: "99" })).toContain(">Launch App<");
  expect(state.request).toHaveBeenCalledOnce();
  emit("RELATIONSHIP_ADD", { id: "10", type: 2 });
  expect(render({}, { channelId: "99" })).not.toContain("Launch App");
});

test("a private MAIN bookmark uses its public record, with custom title and a safe generic fallback", async () => {
  const record = { ...app, embedded_surfaces: [0], flags_new: "512", is_discoverable: false, max_participants: 4 };
  state.request.mockResolvedValueOnce({ status: 200, body: [record] });
  await loadApplication(app.id);
  const link = { linkId: "1-123" };
  expect(render({ spoiler: true }, link)).not.toContain("Tuner");
  expect(render({ flags: MessageFlags.SUPPRESS_EMBEDS }, link)).not.toContain("Tuner");
  expect(state.activity).not.toHaveBeenCalled();
  state.activity.mockReturnValueOnce({ title: "Meet up", description: "<join>", customId: "private-play-code",
    banner: "https://cdn.discordapp.com/attachments-quick-links/1/2/card.png" });
  const html = render({}, link);
  expect(html).toContain("Meet up");
  expect(html).toContain("&lt;join&gt;");
  expect(html).toContain("card.png");
  expect(html).toContain(">Play<");
  expect(html).not.toContain("private-play-code");
  expect(state.history).not.toHaveBeenCalled();
  expect(state.lookup).not.toHaveBeenCalledWith(app.id);
  expect(render({}, link)).toContain("1-4 Players");
});

test("hidden, suppressed and component-only messages do not mount a card", async () => {
  await loadApplication(app.id);
  expect(render({ spoiler: true })).not.toMatch(/Tuner|record.png/);
  expect(render({ flags: MessageFlags.SUPPRESS_EMBEDS })).not.toContain("Tuner");
  expect(render({ flags: MessageFlags.IS_COMPONENTS_V2 })).not.toContain("Tuner");
  state.visible = false;
  expect(render()).not.toContain("Tuner");
  expect(state.lookup).not.toHaveBeenCalled();
});

test("store embeds require a public storefront and hide age-restricted names before looking up products", async () => {
  function display(id: string, nsfw = false) {
    return renderToStaticMarkup(<MessageAccessories channel={{ id: "8", type: ChannelType.GUILD_TEXT, guild_id: "9", nsfw }}
      message={message} appLinks={[{ id, store: {} }]} onStickerMenu={vi.fn()} spoilerEmbeds={false} />);
  }
  await loadApplication(app.id);
  expect(display(app.id)).not.toContain(app.name);
  state.request.mockResolvedValueOnce({ status: 200, body: [{ ...app, id: "11", storefront_available: true,
    content_classification: { developer_age_restricted: true } }] });
  await loadApplication("11");
  expect(display("11", true)).not.toContain(app.name);
  emit("USER_UPDATE", { id: "1", nsfw_allowed: true });
  expect(display("11")).toContain("will not be displayed in spaces");
  expect(display("11", true)).toContain("Tuner Store");
  expect(state.lookup).not.toHaveBeenCalledWith("11");
  state.visible = false;
  expect(display("11", true)).not.toContain(app.name);
});

test("public classification gates the embed before the app name or media can render", async () => {
  state.request.mockResolvedValueOnce({ status: 200, body: [{ ...app, content_classification: { developer_age_restricted: true } }] });
  await loadApplication(app.id);
  expect(render({ nsfw: true })).toContain("will not be displayed.");
  emit("USER_UPDATE", { id: "1", nsfw_allowed: true });
  expect(render()).toContain("will not be displayed in spaces");
  expect(state.lookup).not.toHaveBeenCalledWith(app.id);
  expect(render({ nsfw: true })).toContain("Tuner");
});

test("a user-installable private app offers launcher access in DMs instead of starting consent", async () => {
  await loadApplication(app.id);
  state.lookup.mockReturnValue({ application: { ...app, is_discoverable: false, integration_types_config: {
    1: { oauth2_install_params: { scopes: ["applications.commands"] } },
  } } });
  const html = render({ dm: true });
  expect(html).toContain("Learn More");
  expect(html).not.toContain("Add App");
  expect(state.launch).not.toHaveBeenCalled();
});

test("known friends outrank global trends, then the player limit returns when the feed clears", async () => {
  await loadApplication(app.id);
  state.lookup.mockReturnValue({ application: { ...app, embedded_surfaces: [0], max_participants: 8 } });
  const nova = { ...message.author, username: "nova", avatar: "night" };
  state.history.mockReturnValueOnce({ friends: [nova], trending: true });
  const single = render();
  expect(single).toContain("1 Friend Played");
  expect(single).toContain('alt="nova"');
  expect(single).not.toMatch(/Trending|1-8 Players/);
  state.history.mockReturnValueOnce({ friends: [nova, { ...nova, id: "4", username: "kai" }], trending: false });
  expect(render()).toContain("2 Friends Played");
  state.history.mockReturnValueOnce({ friends: [], trending: true });
  expect(render()).toContain("Trending");
  expect(render()).toContain("1-8 Players");
});

test("only a contextless MAIN grant offers Play directly from a directory link", async () => {
  await loadApplication(app.id);
  const activity = { ...app, embedded_surfaces: [0], flags: 512 };
  state.lookup.mockReturnValueOnce({ application: activity });
  expect(render({ dm: true })).toContain("Play");
  state.lookup.mockReturnValueOnce({ application: { ...activity, flags_new: "0" } });
  expect(render({ dm: true })).toContain("Learn More");
  expect(state.launch).not.toHaveBeenCalled();
});

test("a partial embed cannot offer installation of a known preview app", async () => {
  await loadApplication(app.id);
  state.lookup.mockReturnValue({ application: { ...app, is_discoverable: false } });
  expect(render()).toContain("Add App");
  emit("CONJURING_PROJECT_UPDATE", { project_id: "77", project: { id: "77", preview_application_id: app.id } });
  const preview = render();
  expect(preview).toContain("Tuner");
  expect(preview).not.toContain("Add App");
  emit("CONJURING_PROJECT_UPDATE", { project_id: "77", removed: true });
  expect(render()).toContain("Add App");
});

test("directory discovery takes precedence over install, and invalid links have no action", async () => {
  await loadApplication(app.id);
  const card = render();
  expect(card).toContain("Learn More");
  expect(card).toContain("Music");
  expect(card).toContain("in 6K servers");
  expect(state.history).not.toHaveBeenCalled();
  expect(card).toContain("record.png");
  expect(card).not.toContain("Add App");
  state.lookup.mockReturnValueOnce({ application: { ...app, is_discoverable: false } });
  expect(render()).toContain("Add App");
  state.lookup.mockReturnValueOnce({ invalid: true });
  const invalid = render();
  expect(invalid).toContain("Invalid Link");
  expect(invalid).not.toMatch(/Learn More|Add App|Tuner/);
  expect(state.request).toHaveBeenCalledTimes(1);
});
