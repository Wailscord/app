import { ChannelType } from "@/discord/types";
import { Active, Completed } from "@/stores/events";
import { hasPermission, Permissions, STAGE_MODERATOR } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { stageAgeAllowed } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { channelPermissions } from "../permissions";
import type { MockState } from "../state";
import { iso, sf } from "../util";
import { disconnectStage } from "../voice";
import { fail, noContent, notFound, ok, type Req, type Route } from "./core";
import { changeStageEvent } from "./events";

const denied = () => fail(403, 50013, "Missing Permissions");
const invalid = () => fail(400, 50035, "Invalid Form Body");
const missing = () => fail(404, 10067, "Unknown Stage Instance");
let sequence = 0;

function target(s: MockState, id: unknown) {
  if (typeof id !== "string") return;
  const channel = s.channels.get(id);
  const guild = s.guildOf.get(id);
  if (!guild || !channel || channel.id !== id || channel.type !== ChannelType.GUILD_STAGE_VOICE || channel.guild_id !== guild.id) return;
  const permissions = channelPermissions(s)(channel);
  if (!hasPermission(permissions, Permissions.VIEW_CHANNEL | Permissions.CONNECT) || (channel.nsfw && !ME.nsfw_allowed)) return;
  return { guild, id, permissions, stage: guild.stages.get(id) };
}

function instance({ method, params, body }: Req, s: MockState) {
  const room = target(s, params[0] ?? body.channel_id);
  if (!room) return notFound("Channel");
  const { guild, id, permissions, stage } = room;
  if (stage && (stage.guild_id !== guild.id || stage.channel_id !== id)) return missing();
  if (method === "GET") return stage ? ok(stage) : missing();
  if (!hasPermission(permissions, STAGE_MODERATOR)) return denied();
  if (method === "POST") {
    if (stage) return fail(400, 50035, "Stage already active");
    if (body.send_start_notification && !hasPermission(permissions, Permissions.MENTION_EVERYONE)) return denied();
  } else if (!stage) return missing();
  if ((body.channel_id !== undefined && body.channel_id !== id) ||
    (stage && body.guild_scheduled_event_id !== undefined && body.guild_scheduled_event_id !== stage.guild_scheduled_event_id)) return invalid();

  const ending = method === "DELETE";
  let next;
  if (ending && stage) next = stage;
  else {
    const { topic = stage?.topic, privacy_level = 2, guild_scheduled_event_id = null } = body;
    if (typeof topic !== "string" || !topic.trim() || topic.length > 120 || privacy_level !== 2 ||
      (guild_scheduled_event_id !== null && typeof guild_scheduled_event_id !== "string")) return invalid();
    next = stage ? { ...stage, topic } : {
      id: sf(Date.now(), ++sequence), guild_id: guild.id, channel_id: id, topic,
      privacy_level, discoverable_disabled: false, guild_scheduled_event_id,
    };
  }
  const linked = method !== "PATCH" && next.guild_scheduled_event_id !== null
    ? changeStageEvent(next, ending ? Completed : Active, permissions) : undefined;
  if (linked && linked.status !== 200) return linked;
  if (ending) {
    guild.stages.delete(id);
    disconnectStage(guild, id);
  } else guild.stages.set(id, next);
  if (linked) dispatch("GUILD_SCHEDULED_EVENT_UPDATE", linked.body);
  dispatch(ending ? "STAGE_INSTANCE_DELETE" : stage ? "STAGE_INSTANCE_UPDATE" : "STAGE_INSTANCE_CREATE", next);
  return ending ? noContent() : ok(next);
}

function voiceState({ params: [guildId, userId], body }: Req, s: MockState) {
  const room = target(s, body.channel_id);
  if (!room || guildId !== room.guild.id) return notFound("Channel");
  const self = userId === "@me";
  const moderate = hasPermission(room.permissions, STAGE_MODERATOR);
  if (!self && (!moderate || userId === ME.id ||
    !room.guild.voiceStates.some((v) => v.channel_id === room.id && v.user_id === ME.id))) return denied();
  const voice = room.guild.voiceStates.find((v) => v.channel_id === room.id && v.user_id === (self ? ME.id : userId));
  if (!voice) return notFound("Voice State");
  const { suppress, request_to_speak_timestamp: timestamp } = body;
  if (timestamp != null && (typeof timestamp !== "string" || !Number.isFinite(Date.parse(timestamp)))) return invalid();
  if (suppress === true) {
    voice.suppress = true;
    voice.request_to_speak_timestamp = null;
    voice.self_stream = voice.self_video = false;
    if (self) voice.self_mute = true;
  } else if (suppress === false) {
    if (self) {
      if (!stageAgeAllowed() || (voice.suppress && (!moderate || voice.request_to_speak_timestamp != null))) return denied();
      if (timestamp !== null) return invalid();
      voice.request_to_speak_timestamp = null;
    } else {
      if (!voice.suppress) return invalid();
      voice.request_to_speak_timestamp = timestamp ?? voice.request_to_speak_timestamp ?? iso(Date.now());
    }
    voice.suppress = false;
  } else {
    if (!self || !voice.suppress || suppress !== undefined || timestamp === undefined) return invalid();
    if (timestamp !== null && (!stageAgeAllowed() || !hasPermission(room.permissions, Permissions.REQUEST_TO_SPEAK))) return denied();
    voice.request_to_speak_timestamp = timestamp;
  }
  dispatch("VOICE_STATE_UPDATE", voice);
  return noContent();
}

const item = /^\/stage-instances\/(\d+)$/;
export const stageRoutes: Route[] = [
  { method: "POST", pattern: /^\/stage-instances$/, handler: instance },
  { method: "GET", pattern: item, handler: instance },
  { method: "PATCH", pattern: item, handler: instance },
  { method: "DELETE", pattern: item, handler: instance },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/voice-states\/(@me|\d+)$/, handler: voiceState },
];
