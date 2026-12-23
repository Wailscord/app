import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import type { ButtonProps, PopoutProps } from "@/components/common";
import { ChannelType, RelationshipType, type Channel, type Message } from "@/discord/types";
import { getPath, navigate } from "@/router";
import { loadApplication } from "@/stores/applications";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { emit } from "@/stores/dispatcher";
import { Permissions } from "@/utils/permissions";
import { MessageType } from "../../constants";
import { FriendAcceptedMessage } from "./FriendAcceptedMessage";
import { friendAcceptedPreview } from "./friendAcceptedCopy";
import { gameChatApplicationId, gameChatVisible } from "./gameChatCopy";
import { GameChatMessage } from "./GameChatMessage";
import { useSystemReplyContent } from "./replyCopy";
import { VoiceSessionMessage } from "./VoiceSessionMessage";
import { voiceSessionPreview } from "./voiceSessionCopy";

const ui = vi.hoisted(() => ({ expand: false, join: vi.fn(), watch: vi.fn(), click: undefined as (() => void) | undefined }));
vi.mock("@/platform/native", () => ({
  DiscordService: { request: vi.fn(async () => ({ status: 200, body: [{ id: "70", name: "Puzzle" }] })) },
  AppService: { setLocation: vi.fn(async () => {}) },
  NativeEvents: { onConnection: () => vi.fn() }, proxied: (url: string) => url,
}));
vi.mock("@/views/audio/GuildVoiceJoin", () => ({ joinVoiceShortcut: ui.join }));
vi.mock("@/views/audio/watchStream", () => ({ watchStream: ui.watch, useWatching: () => null }));
vi.mock("@/views/profile", () => ({ UserPopout: () => null }));
vi.mock("@/components/common/Popout", () => ({
  Popout: ({ children, renderPopout }: PopoutProps) => <>{children}{ui.expand && renderPopout({ closePopout: vi.fn(), position: "bottom" })}</>,
}));
vi.mock(import("@/components/common/Button"), async (original) => {
  const { Button } = await original();
  return { Button: (props: ButtonProps) => {
    if (!props.disabled && props.children === "Join") ui.click = props.onClick as () => void;
    return <Button {...props} />;
  } };
});

const [me, ada, ben, cam, dee, lee] = ["Me", "Ada", "Ben", "Cam", "Dee", "Lee"].map((username, index) => ({
  id: String(index + 1), username, discriminator: "0", global_name: null, avatar: null,
}));
const chat: Channel = { id: "11", guild_id: "10", type: ChannelType.GUILD_TEXT };
const room: Channel = { id: "12", guild_id: "10", type: ChannelType.GUILD_VOICE, name: "Movie night" };
const dm: Channel = { id: "21", type: ChannelType.DM, recipient_ids: [ada.id] };
const message: Message = {
  id: "1000", channel_id: chat.id, guild_id: chat.guild_id, author: ada, content: "", type: MessageType.VOICE_SESSION,
  message_reference: { channel_id: room.id, guild_id: chat.guild_id }, call: { participants: [ada.id], ended_timestamp: null },
  timestamp: "2026-12-01T10:00:00Z", edited_timestamp: null, mentions: [], tts: false, mention_everyone: false,
  mention_roles: [], attachments: [], embeds: [], pinned: false,
};
const accepted = { ...message, type: MessageType.FRIEND_REQUEST_ACCEPTED, channel_id: dm.id, guild_id: undefined, call: undefined, message_reference: undefined };
const guild = {
  id: chat.guild_id, name: "Lounge", owner_id: "9", joined_at: message.timestamp,
  roles: [{ id: chat.guild_id, permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT | Permissions.READ_MESSAGE_HISTORY) }],
  members: [me, ada, ben, cam, dee].map(({ id }) => ({ user_id: id, roles: [], flags: 0 })),
  channels: [chat, room],
  voice_states: [ada, ben, lee].map(({ id }) => ({ user_id: id, guild_id: chat.guild_id, channel_id: room.id, session_id: `voice${id}`, self_stream: id === ben.id })),
};
const ready = { user: me, users: [ada, ben, cam, dee, lee], guilds: [guild], session_id: "mine", auth_session_id_hash: "account", private_channels: [dm], cached_messages: { [chat.id]: [message] } };
const ended = { ...message, call: { participants: [ada.id, ben.id, cam.id, dee.id], ended_timestamp: "2026-12-01T10:08:00Z" } };

beforeEach(() => {
  emit("READY", ready);
  navigate("/channels/10/11");
  ui.click = undefined;
  ui.expand = false;
  ui.join.mockReset();
  ui.watch.mockReset();
});
afterEach(() => {
  emit("LOGOUT", null);
  for (const store of [useUserStore, useLurkingStore]) Object.assign(store.getInitialState(), store.getState());
});

function voice(source = message) {
  return renderToStaticMarkup(<VoiceSessionMessage message={source} channel={chat} compact />);
}
function friend(source: Message, channel = dm) {
  return renderToStaticMarkup(<FriendAcceptedMessage message={source} channel={channel} compact={false} />);
}

test("a live stream advertises only the named broadcaster and the playing activity, not a Twitch status", () => {
  const stream = { ...message, type: MessageType.GUILD_STREAM, author: ben };
  emit("PRESENCE_UPDATE", { guild_id: guild.id, user: ben, status: "online",
    activities: [{ type: 1, name: "Twitch" }, { type: 0, name: "Orbit Ranch", details: "Private room" }] });
  const html = voice(stream);
  expect(html).toContain("Now streaming Orbit Ranch.");
  expect(html).toContain("Join Stream");
  expect(html).not.toContain("Private room");
  expect(voiceSessionPreview(stream, chat)).toBe("Ben is live. Join Stream");
  expect(voice({ ...stream, author: ada })).toBe("");
  expect(voice({ ...stream, message_reference: { channel_id: room.id } })).toBe("");
  expect(ui.join).not.toHaveBeenCalled();
  emit("VOICE_STATE_UPDATE", { ...guild.voice_states[1], self_stream: false });
  expect(voice(stream)).toBe("");
  expect(voiceSessionPreview(stream, chat)).toBeNull();
});

test("an ended stream requires an accessible room and never links to a subsequent broadcast", () => {
  const stream = { ...ended, author: ben, type: MessageType.GUILD_STREAM };
  expect(voice(stream)).toContain("was live for 8 minutes in Movie night");
  expect(voiceSessionPreview(stream, chat)).toBe("Ben was live for 8 minutes.");
  expect(voice(stream)).not.toContain("Join Stream");
  expect(voice({ ...stream, call: { ...stream.call, ended_timestamp: "not a date" } })).toBe("");
  expect(voice({ ...stream, message_reference: { guild_id: "99", channel_id: room.id } })).toBe("");
  emit("CHANNEL_UPDATE", { ...room, permission_overwrites: [{ type: 0, id: guild.id, allow: "0", deny: String(Permissions.CONNECT) }] });
  expect(voice(stream)).toBe("");
  expect(voiceSessionPreview(stream, chat)).toBeNull();
});

test("game notices and passive previews ignore embedded names and render only confirmed public metadata", async () => {
  for (const store of [useUserStore, useLurkingStore]) Object.assign(store.getInitialState(), store.getState());
  const app = { application_id: "70", application: { id: "70", name: "Spoof" } };
  const nux = { ...accepted, ...app, type: MessageType.IN_GAME_MESSAGE_NUX };
  const link = { ...message, ...app, type: MessageType.CHANNEL_LINKED_TO_LOBBY };
  function Preview({ source, channel }: { source: Message; channel: Channel }) {
    return useSystemReplyContent(source, channel, null);
  }
  expect(renderToStaticMarkup(<Preview source={nux} channel={dm} />)).toBe("");
  await loadApplication("70", true);
  const html = renderToStaticMarkup(<GameChatMessage message={nux} channel={dm} compact />);
  expect(html).toContain("Puzzle");
  expect(html).toContain("27893392334359");
  expect(html).not.toContain("Spoof");
  expect(html).not.toContain("<time");
  expect(renderToStaticMarkup(<Preview source={nux} channel={dm} />)).toContain("messaged you from Puzzle");
  const lobby = renderToStaticMarkup(<GameChatMessage message={link} channel={chat} compact={false} />);
  expect(lobby).toContain("<time");
  expect(lobby).toContain("29216887858967");
  expect(renderToStaticMarkup(<Preview source={link} channel={chat} />)).toContain("has linked this channel to Puzzle");
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: ada.id });
  expect(renderToStaticMarkup(<Preview source={nux} channel={dm} />)).toBe("");
  expect(renderToStaticMarkup(<GameChatMessage message={link} channel={chat} compact />)).toBe("");
});

test("a game-chat prompt belongs to the actual incoming DM peer, never to a sender in another conversation", () => {
  const source = { ...accepted, type: MessageType.IN_GAME_MESSAGE_NUX, application_id: "70" };
  expect(gameChatApplicationId(source, dm)).toBe("70");
  expect(gameChatApplicationId({ ...source, author: me }, dm)).toBeUndefined();
  expect(gameChatApplicationId({ ...source, author: ben }, dm)).toBeUndefined();
  expect(gameChatApplicationId({ ...source, webhook_id: "91" }, dm)).toBeUndefined();
  expect(gameChatApplicationId({ ...source, application_id: "0" }, dm)).toBeUndefined();
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: ada.id });
  expect(gameChatApplicationId(source, dm)).toBeUndefined();
});

test("lobby history uses the event application and hides restricted games or inaccessible source channels", () => {
  const source = { ...message, type: MessageType.CHANNEL_LINKED_TO_LOBBY, application_id: "70" };
  emit("CHANNEL_UPDATE", { ...chat, linked_lobby: { application_id: "77" } });
  expect(gameChatApplicationId(source, chat)).toBe("70");
  expect(gameChatApplicationId({ ...source, guild_id: "11" }, chat)).toBeUndefined();
  expect(gameChatApplicationId({ ...source, message_reference: { type: 1, channel_id: chat.id } }, chat)).toBeUndefined();
  const app = { id: "70", name: "Puzzle" };
  expect(gameChatVisible(app, chat)).toBe(true);
  expect(gameChatVisible({ ...app, content_classification: { developer_age_restricted: true } }, chat)).toBe(false);
  emit("CHANNEL_UPDATE", { ...chat, permission_overwrites: [{ type: 0, id: guild.id, allow: "0", deny: String(Permissions.READ_MESSAGE_HISTORY) }] });
  expect(gameChatApplicationId(source, chat)).toBeUndefined();
});

test("hovering a live room discloses only current members and never joins or watches", () => {
  ui.expand = true;
  const html = voice();
  expect(html).toContain("Movie night");
  expect(html).toContain("Watch Stream");
  expect(html).toContain('alt="Ben"');
  expect(html).not.toContain("Lee");
  expect(ui.watch).not.toHaveBeenCalled();
  expect(ui.join).not.toHaveBeenCalled();
  expect(getPath()).toBe("/channels/10/11");
  assert.isDefined(ui.click);
  ui.click();
  expect(getPath()).toBe("/channels/10/12");
  expect(ui.join).toHaveBeenCalledOnce();
  const request = ui.join.mock.calls[0][0] as () => unknown;
  expect(request()).toMatchObject({ channel: { id: room.id, guild_id: guild.id } });
  emit("MESSAGE_UPDATE", { id: message.id, channel_id: chat.id, call: ended.call });
  expect(request()).toBeUndefined();
  expect(ui.watch).not.toHaveBeenCalled();
});

test("a blocked owner and a stale gateway cannot leak stream or participant state", () => {
  ui.expand = true;
  emit("RELATIONSHIP_ADD", { id: ben.id, type: RelationshipType.BLOCKED });
  const html = voice();
  expect(html).not.toContain("Ben");
  expect(html).not.toContain("Watch Stream");
  emit("CONNECTION_CLOSED", {});
  assert.isDefined(ui.click);
  ui.click();
  expect(ui.join).not.toHaveBeenCalled();
  expect(voice()).not.toContain("Movie night");
});

test("missing, cross-guild, non-voice and denied references retain plain copy without controls", () => {
  expect(voiceSessionPreview(message, chat)).toBe("Ada started a voice hangout.");
  for (const reference of [undefined, { channel_id: "404" }, { channel_id: chat.id }, { channel_id: room.id, guild_id: "99" }]) {
    const html = voice({ ...message, call: undefined, message_reference: reference });
    expect(html).toContain("started a voice hangout.");
    expect(html).not.toContain("<button");
  }
  emit("CHANNEL_UPDATE", { ...room, permission_overwrites: [{ type: 0, id: guild.id, allow: "0", deny: String(Permissions.CONNECT) }] });
  expect(voice()).not.toContain("Movie night");
  expect(voiceSessionPreview(ended, chat)).toBe("Ada was hanging out for 8 minutes.");
  emit("GUILD_DELETE", { id: guild.id });
  expect(voice()).toBe("");
  expect(voiceSessionPreview(ended, chat)).toBeNull();
});

test("ended hangouts preserve wire order, use a full participant popout, and never link a room", () => {
  const html = voice(ended);
  expect(html).toContain("compactSystemMessage");
  expect(html).toContain("2 others");
  expect(html).not.toContain("Movie night");
  expect(html).not.toContain("Cam");
  expect(voiceSessionPreview(ended, chat)).toBe("Ada, Ben, and 2 others were hanging out for 8 minutes.");
  ui.expand = true;
  const opened = voice(ended);
  for (const user of [ada, ben, cam, dee]) expect(opened).toContain(`>${user.username}</div>`);
  expect(opened).not.toContain("Join");
});

test("unknown, duplicate, nonmember, ignored and blocked IDs do not affect names or counts", () => {
  const sample = { ...ended, call: { ...ended.call, participants: ["404", cam.id, ada.id, cam.id, ben.id, lee.id, dee.id] } };
  emit("RELATIONSHIP_ADD", { id: dee.id, type: RelationshipType.BLOCKED });
  expect(voiceSessionPreview(sample, chat)).toBe("Ada, Cam, and Ben were hanging out for 8 minutes.");
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: cam.id });
  expect(voiceSessionPreview(sample, chat)).toBe("Ada and Ben were hanging out for 8 minutes.");
  expect(voice(sample)).not.toMatch(/Lee|Cam|Dee|others/);
  emit("LOGOUT", null);
  expect(voice(sample)).toBe("");
  expect(voiceSessionPreview(sample, chat)).toBeNull();
});

test.each([
  [me, "", "You accepted Ada's friend request."],
  [ada, "", "Ada accepted your friend request."],
  [me, "Hello", "You accepted Ada's friend request. They said: Hello"],
  [ada, "Hello", "Ada accepted your friend request. You said: Hello"],
] as const)("friend acceptance uses the DM peer, direction and note (%j, %s)", (author, content, expected) => {
  const source = { ...accepted, author, content };
  expect(friendAcceptedPreview(source, dm)).toBe(expected);
  const html = friend(source);
  expect(html.replaceAll(/<[^>]+>/g, "").replaceAll("&#x27;", "'")).toContain(expected);
  expect(html).toContain("username clickable");
});

test("notes are text, not markup, and cannot escape the current private conversation", () => {
  const source = { ...accepted, content: "<a>**hi**</a>" };
  expect(friend(source)).toContain("&lt;a&gt;**hi**&lt;/a&gt;");
  expect(friend({ ...source, author: ben })).toBe("");
  expect(friend(source, chat)).toBe("");
  expect(friend(source, { ...dm, type: ChannelType.GROUP_DM })).toBe("");
  expect(friend(source, { ...dm, recipients: [ben] })).toBe("");
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: ada.id });
  expect(friend({ ...source, author: me })).toBe("");
  expect(friendAcceptedPreview(source, dm)).toBeNull();
  emit("READY", { ...ready, private_channels: [{ ...dm, recipient_ids: [ben.id] }] });
  expect(friend({ ...source, author: me })).toBe("");
  emit("LOGOUT", null);
  expect(friend(source)).toBe("");
});
