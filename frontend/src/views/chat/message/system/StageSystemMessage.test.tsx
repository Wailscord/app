import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type Message, type User } from "@/discord/types";
import { emit } from "@/stores/dispatcher";
import { Active, Scheduled, Stage, type ScheduledEvent } from "@/stores/events";
import { getMessage } from "@/stores/message";
import { Permissions, STAGE_MODERATOR } from "@/utils/permissions";
import { idFromTimestamp } from "@/utils/snowflake";
import { MessageType } from "../../constants";
import { StageSystemMessage } from "./StageSystemMessage";

const { request, showToast } = vi.hoisted(() => ({ request: vi.fn(), showToast: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (url: string) => url }));
vi.mock("@/extensions/registry", () => ({ showToast }));
vi.mock("@/router", () => ({ navigate: vi.fn(), channelPath: vi.fn() }));
vi.mock("@/views/menus/shared", () => ({ openModal: vi.fn() }));
vi.mock("@/views/events/GuildEvents", () => ({ EventCard: ({ event }: { event: ScheduledEvent }) => <article>{event.description}</article> }));
vi.mock("../Header", () => ({
  Username: ({ user }: { user: User }) => <strong data-profile={user.id}>{user.username}</strong>,
  MessageTimestamp: () => <time>12:00</time>,
}));
let click: () => Promise<void>;
vi.mock("@/components/common", () => ({
  Button: ({ onClick, children }: { onClick: typeof click; children: ReactNode }) => {
    click = onClick;
    return <button>{children}</button>;
  },
}));

const channel: Channel = { id: "200", guild_id: "100", type: ChannelType.GUILD_STAGE_VOICE };
const stage = { id: "300", guild_id: "100", channel_id: "200", topic: "Open <mic>", privacy_level: 2 };
const timestamp = "2026-03-05T12:00:00.123Z";
const hand: Message = {
  id: idFromTimestamp(Date.parse(timestamp)), channel_id: "200", guild_id: "100", type: MessageType.STAGE_RAISE_HAND,
  author: { id: "2", username: "Cleo", discriminator: "0", avatar: null, global_name: null },
  content: "", timestamp: "2026-03-05T12:00:01.000Z", attachments: [], embeds: [], mentions: [], mention_roles: [],
  edited_timestamp: null, pinned: false, mention_everyone: false, tts: false,
};
const listener = { user_id: "2", session_id: "other", guild_id: "100", channel_id: "200", suppress: true, request_to_speak_timestamp: timestamp };
const local = { user_id: "1", session_id: "local", guild_id: "100", channel_id: "200", suppress: false };
const rights = Permissions.VIEW_CHANNEL | Permissions.CONNECT | Permissions.READ_MESSAGE_HISTORY | STAGE_MODERATOR;
function ready(permissions = rights) {
  emit("READY", {
    user: { id: "1" }, session_id: "local", guilds: [{
      id: "100", owner_id: "9", channels: [channel], roles: [{ id: "100", permissions: String(permissions) }],
      stage_instances: [stage], guild_scheduled_events: [{ id: "400", channel_id: "200", guild_id: "100", status: Active,
        entity_type: Stage, name: stage.topic, description: "Live discussion" }],
    }],
  });
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "200", kind: "initial", limit: 50, messages: [hand] });
  emit("VOICE_STATE_UPDATE", local);
  emit("VOICE_STATE_UPDATE", listener);
}
function render(message = hand) {
  return renderToStaticMarkup(<StageSystemMessage message={message} channel={channel} compact />);
}
afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
  showToast.mockReset();
});

test.each([
  [MessageType.STAGE_START, "started Open &lt;mic&gt;"],
  [MessageType.STAGE_END, "ended Open &lt;mic&gt;"],
  [MessageType.STAGE_TOPIC, "changed the Stage topic: Open &lt;mic&gt;"],
  [MessageType.STAGE_SPEAKER, "is now a speaker."],
  [MessageType.STAGE_RAISE_HAND, "requested to speak."],
] as const)("Stage message %i preserves profile, topic, and compact timestamp", (type, copy) => {
  const html = render({ ...hand, type, content: stage.topic });
  expect(html).toContain('data-profile="2">Cleo</strong>');
  expect(html).toContain("compactSystemMessage");
  expect(html.replaceAll(/<[^>]+>/g, "")).toContain(`Cleo ${copy}12:00`);
});

test("only a matching visible active event in this Stage accompanies the start", () => {
  ready();
  const start = { ...hand, type: MessageType.STAGE_START, content: stage.topic };
  expect(render(start)).toContain("Live discussion");
  expect(render({ ...start, content: `${stage.topic} ` })).not.toContain("Live discussion");
  expect(render({ ...start, type: MessageType.STAGE_TOPIC })).not.toContain("Live discussion");
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { guild_id: "100", id: "400", status: Scheduled, entity_type: Stage, channel_id: "200", name: stage.topic, description: "Live discussion" });
  expect(render(start)).not.toContain("Live discussion");
  ready(rights & ~Permissions.VIEW_CHANNEL);
  expect(render(start)).not.toContain("Live discussion");
});

test("a hand matches the snowflake millisecond, not message.timestamp, and only while suppressed", () => {
  ready();
  expect(render()).toContain("Invite to Speak");
  expect(render({ ...hand, id: "bad" })).not.toContain("Invite to Speak");
  emit("VOICE_STATE_UPDATE", { ...listener, request_to_speak_timestamp: hand.timestamp });
  expect(render()).not.toContain("Invite to Speak");
  emit("VOICE_STATE_UPDATE", { ...listener, suppress: false });
  expect(render()).not.toContain("Invite to Speak");
});

test("mute alone, another device, a disconnected gateway or a replaced participant cannot authorize an invite", async () => {
  ready(rights & ~Permissions.MOVE_MEMBERS);
  expect(render()).not.toContain("Invite to Speak");
  ready();
  emit("VOICE_STATE_UPDATE", { ...local, session_id: "remote" });
  expect(render()).not.toContain("Invite to Speak");
  emit("VOICE_STATE_UPDATE", local);
  expect(render()).toContain("Invite to Speak");
  emit("VOICE_STATE_UPDATE", { ...listener, session_id: "replacement" });
  await click();
  expect(render()).toContain("Invite to Speak");
  emit("CONNECTION_CLOSED", null);
  await click();
  expect(render()).not.toContain("Invite to Speak");
  expect(request).not.toHaveBeenCalled();
});

test("permission loss after rendering blocks the request", async () => {
  ready();
  expect(render()).toContain("Invite to Speak");
  emit("GUILD_ROLE_UPDATE", { guild_id: "100", role: { id: "100", permissions: String(rights & ~Permissions.MUTE_MEMBERS) } });
  await click();
  expect(render()).not.toContain("Invite to Speak");
  expect(request).not.toHaveBeenCalled();
});

test("one PATCH per hand; gateway confirmation before REST still dismisses only the local row", async () => {
  ready();
  expect(render()).toContain("Invite to Speak");
  request.mockResolvedValue({ status: 204 });
  const first = click();
  const duplicate = click();
  emit("VOICE_STATE_UPDATE", { ...listener, suppress: false });
  await Promise.all([first, duplicate]);
  await click();
  expect(request.mock.calls).toEqual([["PATCH", "/guilds/100/voice-states/2", null, { channel_id: "200", suppress: false }]]);
  expect(getMessage("200", hand.id)).toBeUndefined();
});

test("failure leaves the row retryable and a late success cannot remove a new session's row", async () => {
  ready();
  expect(render()).toContain("Invite to Speak");
  request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await click();
  expect(showToast).toHaveBeenCalledWith("Denied", { kind: "error" });
  expect(getMessage("200", hand.id)).toBe(hand);
  request.mockResolvedValueOnce({ status: 204 });
  const retry = click();
  ready();
  await retry;
  expect(request).toHaveBeenCalledTimes(2);
  expect(getMessage("200", hand.id)).toBe(hand);
});
