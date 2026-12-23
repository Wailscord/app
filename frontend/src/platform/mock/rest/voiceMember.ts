import { ChannelType } from "@/discord/types";
import { hasPermission, Permissions } from "@/utils/permissions";
import { voiceChannelFull } from "@/utils/voiceCapacity";
import { dispatch } from "../emitter";
import { ME } from "../fixtures/users";
import { channelPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { fail, noContent, notFound, ok, type Req } from "./core";

const denied = () => fail(403, 50013, "Missing Permissions");
const invalid = () => fail(400, 50035, "Invalid Form Body");

export const voiceRegions = [
  { id: "us-east", name: "US East" }, { id: "rotterdam", name: "Rotterdam", optimal: true },
  { id: "frankfurt", name: "Frankfurt" }, { id: "singapore", name: "Singapore" },
];

export function patchCallRegion({ params: [id], body }: Req, s: MockState) {
  const channel = s.channels.get(id);
  if (!channel || s.privateVoice?.channel_id !== id || s.privateVoice.user_id !== ME.id ||
    (channel.type !== ChannelType.DM && (channel.type !== ChannelType.GROUP_DM || channel.application_id != null))) return denied();
  const message = s.messages.get(id)?.findLast((m) => m.call?.ended_timestamp === null);
  if (!message?.call?.participants.includes(ME.id)) return notFound("Call");
  const region = body.region;
  if (typeof region !== "string" || !voiceRegions.some((r) => r.id === region) || Object.keys(body).length !== 1) return invalid();
  if ((s.callRegions.get(message) ?? "rotterdam") !== region) {
    s.callRegions.set(message, region);
    dispatch("CALL_UPDATE", { channel_id: id, message_id: message.id, region });
  }
  return noContent();
}

function voiceChannel(s: MockState, guildId: string, id: string) {
  const channel = s.channels.get(id);
  if (channel?.guild_id !== guildId || (channel.nsfw && !ME.nsfw_allowed)) return;
  if (channel.type === ChannelType.GUILD_VOICE || channel.type === ChannelType.GUILD_STAGE_VOICE) return channel;
}

export function patchVoiceMember({ params: [guildId, target], body }: Req, s: MockState) {
  const fields = Object.keys(body);
  const field = fields[0];
  if (fields.length !== 1 || (field !== "mute" && field !== "deaf" && field !== "channel_id")) return invalid();
  const value = body[field];
  const guild = visibleGuild(guildId);
  if (!guild) return notFound("Guild");
  const userId = target === "@me" ? ME.id : target;
  const memberIndex = guild.members.findIndex((m) => m.user_id === userId);
  if (memberIndex < 0) return notFound("Member");
  const index = guild.voiceStates.findIndex((v) => v.user_id === userId);
  const voice = guild.voiceStates[index];
  if (!voice?.channel_id) return notFound("Voice State");
  const source = voiceChannel(s, guildId, voice.channel_id);
  const permissions = channelPermissions(s);
  const required = field === "mute" ? Permissions.MUTE_MEMBERS : field === "deaf" ? Permissions.DEAFEN_MEMBERS : Permissions.MOVE_MEMBERS;
  if (!source || !hasPermission(permissions(source), Permissions.VIEW_CHANNEL | required)) return denied();

  const next = { ...voice };
  if (field === "channel_id") {
    if (userId === ME.id) return denied();
    if (value !== null) {
      if (typeof value !== "string" || value === source.id) return invalid();
      const destination = voiceChannel(s, guildId, value);
      if (!destination || (destination.type === ChannelType.GUILD_STAGE_VOICE && !guild.stages.has(value))) return notFound("Channel");
      const viewer = permissions(destination);
      if (!hasPermission(viewer, Permissions.VIEW_CHANNEL | Permissions.MOVE_MEMBERS)) return denied();
      if (!hasPermission(viewer, Permissions.CONNECT) && !hasPermission(permissions(destination, undefined, userId), Permissions.CONNECT)) return denied();
      const occupants = guild.voiceStates.filter((v) => v.channel_id === value);
      if (voiceChannelFull(guild.properties, destination, occupants, viewer)) return fail(400, 40032, "Voice channel full");
    }
    next.channel_id = value;
    next.request_to_speak_timestamp = null;
    next.suppress = value !== null && guild.stages.has(value);
    if (next.suppress) {
      next.self_mute = true;
      next.self_video = next.self_stream = false;
    }
  } else {
    if (typeof value !== "boolean") return invalid();
    if (source.type === ChannelType.GUILD_STAGE_VOICE && voice.suppress) return denied();
    next[field] = value;
    if (voice.member) next.member = { ...voice.member, [field]: value };
    guild.members = guild.members.with(memberIndex, { ...guild.members[memberIndex], [field]: value });
  }
  guild.voiceStates = next.channel_id === null ? guild.voiceStates.toSpliced(index, 1) : guild.voiceStates.with(index, next);
  dispatch("VOICE_STATE_UPDATE", next);
  return ok(guild.members[memberIndex]);
}
