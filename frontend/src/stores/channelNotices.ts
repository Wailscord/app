import { defineStore, readJSON, writeJSON } from "./core";
import { on } from "./dispatcher";
import { can, hasElevatedPermissions } from "./permission";
import { canViewEvent } from "./actions/events";
import { getChannel, getPrivateChannels } from "./channel";
import { Active, External, getGuildEvents, Stage, Voice, type ScheduledEvent } from "./events";
import { useCommandMigration } from "./commandMigration";
import { expiredApps, useExpiredSubscriptions } from "./expiredSubscriptions";
import { getGuild, getGuilds } from "./guild";
import { getMemberList } from "./memberList";
import { useStageStore, type StageInstance } from "./stage";
import { getCurrentUser } from "./user";
import type { Channel, Guild } from "@/discord/types";
import { Permissions } from "@/utils/permissions";

const keys = { community: "publicUpsellChannelNoticeGuilds", members: "MAX_MEMBER_COUNT", live: "liveChannelNotices_v2", commands: "CommandsMigrationStore" } as const;
type Hidden = keyof typeof keys;

const load = (kind: Hidden) => new Set(readJSON<string[]>(keys[kind], []));
export const useHiddenNotices = defineStore(() => ({ v: 0, community: load("community"), members: load("members"), live: load("live"), commands: load("commands") }));

function save(kind: Hidden, ids: Set<string>) {
  useHiddenNotices.setState({ [kind]: ids });
  writeJSON(keys[kind], [...ids]);
}

export const hideNotice = (kind: Hidden, id: string) => save(kind, new Set(useHiddenNotices.getState()[kind]).add(id));

function showAgain(id: string) {
  const { live } = useHiddenNotices.getState();
  if (!live.has(id)) return;
  const next = new Set(live);
  next.delete(id);
  save("live", next);
}

on<{ id: string; guild_id: string }>(["GUILD_SCHEDULED_EVENT_UPDATE", "GUILD_SCHEDULED_EVENT_DELETE"], ({ id, guild_id }) => {
  if (!getGuildEvents(guild_id).some((event) => event.id === id)) showAgain(`event-${id}`);
});
on<{ id: string }>("STAGE_INSTANCE_DELETE", ({ id }) => showAgain(`stage-${id}`));

export type ChannelNotice =
  | { kind: "community" | "members" | "mfa" | "commands" }
  | { kind: "apps"; names: string[] }
  | { kind: "stage"; stage: StageInstance; channel: Channel }
  | { kind: "event"; event: ScheduledEvent; channel?: Channel };

const canJoinStage = (channel: Channel) => can(Permissions.VIEW_CHANNEL, channel) && can(Permissions.CONNECT, channel);

function liveNotice(guildId: string): ChannelNotice | undefined {
  const { live } = useHiddenNotices.getState();
  const active = getGuildEvents(guildId).filter((event) => event.status === Active);
  const event = active.find((item) => [Stage, Voice, External].includes(item.entity_type) && canViewEvent(item));
  const stages = useStageStore.getState().byChannel;
  const hosted = active.map((item) => getChannel(item.channel_id)).find((channel) => channel != null);
  const channel = hosted ?? [...stages.values()].filter((stage) => stage.guild_id === guildId)
    .map((stage) => getChannel(stage.channel_id)).find((item) => item != null && canJoinStage(item));
  const stage = channel && stages.get(channel.id);
  const showStage = stage && !live.has(`stage-${stage.id}`);
  if (!event || live.has(`event-${event.id}`)) return showStage ? { kind: "stage", stage, channel } : undefined;
  if (event.entity_type === Stage) return showStage ? { kind: "stage", stage, channel } : undefined;
  if (event.entity_type === External) return { kind: "event", event };
  return channel && { kind: "event", event, channel };
}

export const memberCount = (guild: Guild) => getMemberList(guild.id, "everyone")?.memberCount ?? guild.member_count ?? 0;

export function channelNotice(guildId: string): ChannelNotice | undefined {
  const guild = getGuild(guildId);
  if (!guild) return;
  const hidden = useHiddenNotices.getState();
  const administrator = can(Permissions.ADMINISTRATOR, guild);
  if (administrator && !hidden.community.has(guildId) && memberCount(guild) >= 1000 && !guild.features.includes("COMMUNITY")) return { kind: "community" };
  if (administrator && !hidden.members.has(guildId) && guild.max_members != null && guild.max_members > 0 &&
    guild.max_members - memberCount(guild) <= 10_000) return { kind: "members" };
  const live = liveNotice(guildId);
  if (live) return live;
  if (guild.mfa_level === 1 && getCurrentUser()?.mfa_enabled === false && hasElevatedPermissions(guild)) return { kind: "mfa" };
  if (administrator && useCommandMigration.getState().guilds.has(guildId) && !hidden.commands.has(guildId)) return { kind: "commands" };
  const { byGuild, dismissed } = useExpiredSubscriptions.getState();
  const names = administrator ? expiredApps(byGuild.get(guildId) ?? [], dismissed[guildId]) : [];
  if (names.length) return { kind: "apps", names };
}

const lastHidden = "lastHiddenChannelNotice";
export const tipsRested = () => Date.now() - readJSON<number>(lastHidden, 0) >= 86_400_000;
export const restTips = () => writeJSON(lastHidden, Date.now());
export const missesHub = (guild: Guild) => guild.features.includes("LINKED_TO_HUB") && !getGuilds().some((item) => item.features.includes("HUB"));
export const knowsManyPlaces = () => getGuilds().length >= 3 || getPrivateChannels().length >= 20;
