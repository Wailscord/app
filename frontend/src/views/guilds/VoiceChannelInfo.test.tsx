import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, RelationshipType } from "@/discord/types";
import { emit, getChannel, GuildFlags } from "@/stores";
import type { ChannelRoom } from "@/stores/channelRooms";
import { Active, Stage, Voice } from "@/stores/events";
import { Permissions as P } from "@/utils/permissions";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { VoiceChannelInfo, useCategoryVoiceStates, useVoiceDescription } from "./VoiceChannelInfo";
import { VoiceStatus } from "./VoiceStatus";

vi.mock("@/platform/native", () => ({ isMock: false, AppService: {}, DiscordService: {}, NativeEvents: {}, proxied: (s: string) => s }));

const now = Date.UTC(2026, 10, 4, 12);
const rooms: ChannelRoom[] = [{
  app: { id: "22", name: "Chess" },
  instance: { application_id: "22", launch_id: "launch", composite_instance_id: "room", participants: [{ user_id: "3", session_id: "s3" }],
    location: { id: "gc:11", kind: "gc", channel_id: "11", guild_id: "10" } },
}];
const users = ["Me", "Nova", "Ben", "ari", "Cora"].map((username, index) => ({ id: String(index + 1), username }));
const sharing = { guild_id: "10", channel_id: "11", user_id: "2", session_id: "s2", self_stream: true };
const initialPrivacy = { ...useStreamerMode.getInitialState() };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  emit("READY", { user: users[0], users: users.slice(1), session_id: "local", auth_session_id_hash: "account",
    user_guild_settings: [{ guild_id: "10", flags: GuildFlags.OPT_IN_CHANNELS_ON }],
    guilds: [{ id: "10", owner_id: "2", features: ["COMMUNITY"], joined_at: "2026-01-01T00:00:00Z",
      max_video_channel_users: 6, max_stage_video_channel_users: 50,
      roles: [{ id: "10", permissions: String(P.VIEW_CHANNEL | P.CONNECT | P.SET_VOICE_CHANNEL_STATUS) }],
      members: users.map(({ id }) => ({ user_id: id, roles: [], nick: id === "3" ? "Bea" : null })),
      channels: [
        { id: "11", type: ChannelType.GUILD_VOICE, user_limit: 8, voice_start_time: String(now / 1000 - 3723) },
        { id: "12", type: ChannelType.GUILD_STAGE_VOICE, user_limit: 10000 },
        { id: "13", type: ChannelType.GUILD_TEXT },
      ],
      voice_states: ["5", "3", "4"].map(user_id => ({ user_id, channel_id: "11", session_id: `s${user_id}` })).concat(sharing),
    }],
  });
});

afterEach(() => {
  Object.assign(useStreamerMode.getInitialState(), initialPrivacy);
  useStreamerMode.setState(initialPrivacy);
  emit("LOGOUT", null);
  vi.useRealTimers();
});

function subtitle(id = "11", collapsed = true) {
  return renderToStaticMarkup(<VoiceStatus id={id} collapsed={collapsed} rooms={rooms} />);
}

function channel(id: string) {
  const value = getChannel(id);
  assert(value);
  return value;
}

function info(selected = false, collapsed = false, id = "11") {
  return renderToStaticMarkup(<VoiceChannelInfo channel={channel(id)} selected={selected} collapsed={collapsed}>Room icons</VoiceChannelInfo>);
}

function description(id = "11") {
  function Row() {
    return useVoiceDescription(channel(id), rooms);
  }
  return renderToStaticMarkup(<Row />);
}

test("a collapsed category shows only accessible, opted-in rooms outside the current call and selection", () => {
  const channels = [channel("12"), channel("13"), channel("11")];
  function Summary({ selected, connected }: { selected?: string; connected?: string }) {
    return useCategoryVoiceStates("10", channels, selected, connected).map(state => state.user_id).join(",");
  }
  const summary = (selected?: string, connected?: string) => renderToStaticMarkup(<Summary selected={selected} connected={connected} />);
  expect(summary()).toBe("");
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "10", flags: 0 });
  expect(summary()).toBe("2,4,3,5");
  const move = (user_id: string, props: object) => emit("VOICE_STATE_UPDATE", {
    ...sharing, channel_id: "12", self_stream: false, user_id, session_id: `s${user_id}`, ...props,
  });
  move("5", { suppress: false });
  move("2", { suppress: true });
  move("3", { suppress: false, request_to_speak_timestamp: new Date(now).toISOString() });
  expect(summary()).toBe("5,4");
  expect(summary("12")).toBe("4");
  expect(summary("13", "11")).toBe("5");
  expect(summary("12", "11")).toBe("");
  emit("CHANNEL_UPDATE", { id: "12", nsfw: true });
  expect(summary()).toBe("4");
  emit("CHANNEL_UPDATE", { id: "11", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: String(P.VIEW_CHANNEL) }] });
  expect(summary()).toBe("");
});

test("manual markdown outranks the event, collapsed opt-in screen share and room titles", () => {
  expect(subtitle()).toContain("Screensharing");
  expect(subtitle("11", false)).toContain("Chess");
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "10", flags: 0 });
  expect(subtitle()).toContain("Chess");
  const event = { id: "23", guild_id: "10", channel_id: "11", status: Active, entity_type: Voice, name: "Final round" };
  emit("GUILD_SCHEDULED_EVENT_CREATE", event);
  expect(subtitle()).toContain("Final round");
  expect(subtitle()).not.toContain("Chess");
  emit("VOICE_CHANNEL_STATUS_UPDATE", { guild_id: "10", id: "11", status: "**Break**" });
  expect(subtitle()).toMatch(/<strong[^>]*>Break<\/strong>/);
  expect(subtitle()).not.toMatch(/Final round|Chess|<button/);
  expect(subtitle("12")).toBe("");
  emit("GUILD_SCHEDULED_EVENT_CREATE", { ...event, id: "24", channel_id: "12", entity_type: Stage, name: "Panel" });
  expect(subtitle("12")).toContain("Panel");
  emit("CHANNEL_UPDATE", { id: "12", nsfw: true });
  expect(subtitle("12")).toBe("");
});

test("only the connected local session gets the status editor", () => {
  const local = { user_id: "1", guild_id: "10", channel_id: "11", session_id: "local" };
  emit("VOICE_STATE_UPDATE", local);
  expect(subtitle()).toContain('aria-label="Set Channel Status"');
  expect(renderToStaticMarkup(<VoiceStatus id="11" collapsed={false} rooms={[]} />)).toContain("Set a channel status");
  emit("VOICE_STATE_UPDATE", { ...local, session_id: "elsewhere" });
  expect(subtitle()).not.toContain("<button");
});

test("the effective capacity precedes Live, the timer and activity icons", () => {
  emit("VOICE_STATE_UPDATE", { ...sharing, self_video: true });
  expect(info(false, true)).toContain("4 of 6 users");
  expect(info(false, true)).not.toMatch(/Live|timer|Room icons/);
  expect(info(true, true)).toContain(">Live<");
  expect(info(true)).toContain("1:02:03");
  emit("CHANNEL_UPDATE", { id: "11", user_limit: 0 });
  expect(info()).toContain("1:02:03");
  emit("VOICE_CHANNEL_START_TIME_UPDATE", { guild_id: "10", id: "11", voice_start_time: null });
  expect(info()).toContain("4 of 6 users");
  emit("VOICE_STATE_UPDATE", { ...sharing, self_stream: false });
  expect(info()).toContain("Room icons");
  expect(info(false, false, "12")).not.toContain("10,000 users");
  emit("VOICE_STATE_UPDATE", { ...sharing, channel_id: "12", suppress: false });
  expect(info(false, false, "12")).toContain("1 of 50 users");
});

test("the voice description orders speakers and excludes hidden, expired and out-of-guild activities", () => {
  emit("PRESENCE_UPDATE", { guild_id: "10", user: { id: "2" }, status: "online", activities: [
    { type: 0, name: "Chess" }, { type: 2, name: "Quartet" }, { type: 3, name: "Match", timestamps: { end: now + 1000 } },
    { type: 0, name: "Embedded", flags: 256 }, { type: 4, name: "Private" }, { type: 1, name: "Broadcast" },
  ] });
  emit("PRESENCE_UPDATE", { user: { id: "2" }, status: "online", activities: [{ type: 0, name: "DM only" }] });
  expect(description()).toBe("Nova, ari, Bea, and 1 other, 4 of 8 users, call duration 1 hour, 2 minutes, 3 seconds, Active activities in this channel: Chess, Quartet, Match");
  vi.setSystemTime(now + 1000);
  expect(description()).not.toContain("Match");
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
  emit("RELATIONSHIP_ADD", { id: "4", type: RelationshipType.BLOCKED });
  expect(description()).not.toMatch(/Nova|ari|Quartet|DM only/);
  expect(subtitle()).toContain("Chess");
  expect(description("12")).toBe("");
  expect(description("13")).toBe("");
});

test("streamer mode and revoked view access hide both visible and accessible activity", () => {
  useStreamerMode.setState({ enabled: true });
  Object.assign(useStreamerMode.getInitialState(), useStreamerMode.getState());
  expect(description()).not.toMatch(/Nova|Bea|Chess/);
  expect(subtitle()).toBe("");
  emit("CHANNEL_UPDATE", { id: "11", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: String(P.VIEW_CHANNEL) }] });
  expect(description()).toBe("");
  expect(info()).toBe("");
  expect(subtitle()).toBe("");
});
