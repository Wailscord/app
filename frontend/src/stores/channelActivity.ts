import { isSelfActivity, sameActivity, WHITEBOARD_APPLICATION_ID, type EmbeddedActivityInstance } from "@/discord/embeddedActivities";
import { mainActivityEligible, mainActivitySupported, type ChannelActivityTarget, type MainActivityApplication, type MainActivityRoom } from "@/discord/mainActivity";
import { ChannelType, type Channel } from "@/discord/types";
import type { MessageKey } from "@/i18n";
import { hasPermission, Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { voiceChannelFull } from "@/utils/voiceCapacity";
import { fetchAppCommandIndex, useCommandRevision, type ApplicationCommand } from "./actions/composer";
import { showConjureApps } from "./actions/guildIntegrations";
import { getPublicActivity, isProjectApplication, useApplications } from "./applications";
import { getChannel, isAgeRestrictedChannel, isInterviewChannel, isListedConversation, isPrivateChannel, isSpoilerChannel } from "./channel";
import { channelBarrier, restrictedSpace, useAccess } from "./channelAccess";
import { activityContentAllowed, useEmbeddedActivitiesStore } from "./embeddedActivities";
import { isEmbeddedActivityContentFilterEnabled } from "./embeddedActivityAccess";
import { useExperimentStore } from "./experiments";
import { getGuild, isJoinedGuild, isLurkingGuild } from "./guild";
import { useLurkingStore } from "./lurking";
import { getMember, useMemberStore } from "./member";
import { computePermissions } from "./permission";
import { isBlockedOrIgnored, useRelationshipStore } from "./relationship";
import { isApplicationInTestMode } from "./testMode";
import { getCurrentUser, getUser, useUserStore } from "./user";
import { getVoiceState, getVoiceStatesForChannel, useVoiceStateStore } from "./voiceState";

const SCHEDULED_FOR_DELETION = 1 << 9;
const PRIMARY_ENTRY_POINT = 4, USER_INSTALL = 1, BOT_DM = 1;

function activityUser() {
  const { accountId, sessionId } = useEmbeddedActivitiesStore.getState();
  const user = getCurrentUser();
  if (user && user.id === accountId && sessionId && sessionId === useLurkingStore.getState().sessionId) return user;
}

export function privateChannelAllowed(channel: Channel, accountId: string): boolean {
  const peers = channel.recipient_ids;
  if (channel.guild_id != null || channel.parent_id != null || !isListedConversation(channel) || isInterviewChannel(channel) ||
    !peers?.length || channel.type === ChannelType.DM && peers.length !== 1) return false;
  for (const id of peers) {
    if (!snowflake(id) || id === accountId || isBlockedOrIgnored(id)) return false;
    const user = getUser(id) ?? channel.recipients?.find((peer) => peer.id === id);
    if (!user || user.system) return false;
  }
  return true;
}

export function voiceAppEnabled(channel: Channel): boolean {
  if (channel.type !== ChannelType.GUILD_VOICE || !snowflake(channel.id) || !snowflake(channel.guild_id)) return false;
  const guild = getGuild(channel.guild_id);
  return !!guild && !guild.features?.includes("INTERNAL_EMPLOYEE_ONLY") && showConjureApps(guild.id);
}

function activityChannel(app: MainActivityApplication, channelId: string, surface: 0 | 1 | 2 = 0): Channel | undefined {
  if (app.id === WHITEBOARD_APPLICATION_ID || !mainActivitySupported(app, getCurrentUser()?.nsfw_allowed, surface)) return;
  const channel = activityDestination(channelId, surface);
  if (channel && surface !== 0 && (channel.application_id !== app.id || isBlockedOrIgnored(app.id) || app.bot?.id && isBlockedOrIgnored(app.bot.id))) return;
  return channel;
}

export function previewChannel(channelId: string) {
  return activityDestination(channelId, 0, true);
}

function activityDestination(channelId: string, surface: 0 | 1 | 2, preview = false): Channel | undefined {
  const user = activityUser();
  const channel = getChannel(channelId);
  if (!user || !channel || !snowflake(channelId) ||
    ((channel.flags ?? 0) & SCHEDULED_FOR_DELETION) || isSpoilerChannel(channel) || restrictedSpace(channel)) return;
  const voice = channel.type === ChannelType.GUILD_VOICE;
  if (surface !== 0) {
    if (surface === 1 ? channel.type !== ChannelType.GUILD_APP : !voiceAppEnabled(channel)) return;
    if (!isJoinedGuild(channel.guild_id)) return;
  } else {
    if (isPrivateChannel(channel)) return privateChannelAllowed(channel, user.id) ? channel : undefined;
    if (!voice && channel.type !== ChannelType.GUILD_TEXT && channel.type !== ChannelType.GUILD_SPACE) return;
  }
  const guildId = channel.guild_id;
  if (!snowflake(guildId)) return;
  const guild = getGuild(guildId);
  const member = getMember(guildId, user.id);
  if (!guild || guild.afk_channel_id === channelId || isLurkingGuild(guildId) || member?.pending ||
    (!member && guild.owner_id !== user.id) || channelBarrier(channel, guildId)) return;
  if (channel.parent_id != null) {
    const parent = getChannel(channel.parent_id);
    if (parent?.type !== ChannelType.GUILD_CATEGORY || parent.guild_id !== guildId || parent.nsfw ||
      isSpoilerChannel(parent) || ((parent.flags ?? 0) & SCHEDULED_FOR_DELETION)) return;
  }
  if (surface === 1) return channel;
  const permissions = computePermissions(channel);
  if (surface === 0 && !hasPermission(permissions, Permissions.USE_EMBEDDED_ACTIVITIES)) return;
  if (voice) {
    if (!hasPermission(permissions, Permissions.CONNECT)) return;
    if (preview) return channel;
    const current = getVoiceState(guildId, user.id);
    const local = current?.channel_id === channelId && current.session_id === useEmbeddedActivitiesStore.getState().sessionId;
    if (!local && (surface === 2 || voiceChannelFull(guild, channel, getVoiceStatesForChannel(channelId), permissions))) return;
  }
  return channel;
}

export function activityJoinProblem(app: MainActivityApplication, channelId: string): MessageKey {
  const user = getCurrentUser(), channel = getChannel(channelId), config = app.embedded_activity_config;
  if (!user) return "Etp6uI";
  if (config?.requires_age_gate && user.nsfw_allowed === false) return "4WuFRE";
  if (config?.supported_platforms && !config.supported_platforms.includes("web")) return "UXoQTp";
  const guild = getGuild(channel?.guild_id);
  if (!channel || !isPrivateChannel(channel) && (!guild || guild.afk_channel_id === channelId)) return "Etp6uI";
  if (!guild) return "Etp6uI";
  const permissions = computePermissions(channel);
  if (!hasPermission(permissions, Permissions.USE_EMBEDDED_ACTIVITIES)) return "hHGrWz";
  if (isAgeRestrictedChannel(channel) && user.nsfw_allowed !== true) return "pKLV22";
  if (channel.type === ChannelType.GUILD_VOICE) {
    if (voiceChannelFull(guild, channel, getVoiceStatesForChannel(channelId), permissions)) return "rZfiNq";
    if (!hasPermission(permissions, Permissions.CONNECT)) return "w5SAps";
  }
  return "Etp6uI";
}

export function usesProjectFrame(app: MainActivityApplication): boolean {
  const surfaces = app.embedded_surfaces;
  if (surfaces?.includes(1) || surfaces?.includes(2)) return isProjectApplication(app);
  const known = getPublicActivity(app.id)?.embedded_surfaces;
  return !!(known?.includes(1) || known?.includes(2)) && isProjectApplication(app);
}

export function canSupplyActivitySource(app: MainActivityApplication, channelId: string, guildId: string): boolean {
  if (isApplicationInTestMode(app.id) || !isJoinedGuild(guildId) || isBlockedOrIgnored(app.id) || app.bot && isBlockedOrIgnored(app.bot.id)) return false;
  return mainActivityEligible(app, getCurrentUser()?.nsfw_allowed) && activityChannel(app, channelId)?.guild_id === guildId;
}

export function appChannelTarget(app: MainActivityApplication, channelId: string): ChannelActivityTarget | undefined {
  const channel = activityChannel(app, channelId, 1);
  if (channel) return { appChannel: true, guildId: channel.guild_id, channelId };
}

export function voiceAppTarget(app: MainActivityApplication, channelId: string, voiceCallId: string): ChannelActivityTarget | undefined {
  const channel = voiceCallId && !isApplicationInTestMode(app.id) && activityChannel(app, channelId, 2);
  if (channel) return { voiceCallId, channelId, guildId: channel.guild_id };
}

export function useAppChannelProfileUser(app: MainActivityApplication, guildId: string, userId: string) {
  const user = useUserStore(() => getUser(userId));
  const member = useMemberStore(() => getMember(guildId, userId));
  const restricted = useRelationshipStore(() => isBlockedOrIgnored(userId));
  if (!user || user.system || restricted || member?.pending) return;
  if (member || user.bot && user.id === app.bot?.id) return user;
}

function liveInstance(applicationId: string, channelId: string): EmbeddedActivityInstance | null | undefined {
  let found: EmbeddedActivityInstance | undefined;
  for (const instance of useEmbeddedActivitiesStore.getState().instances.values()) {
    if (instance.application_id !== applicationId || instance.location.channel_id !== channelId) continue;
    if (found) return null;
    found = instance;
  }
  return found;
}

type Selection = { target?: ChannelActivityTarget; joined: boolean; instance?: EmbeddedActivityInstance };
const unavailable: Selection = { joined: false };

function selection(app: MainActivityApplication, channel: Channel, instance: EmbeddedActivityInstance | null | undefined): Selection {
  if (instance === null) return unavailable;
  const guildId = channel.guild_id;
  const target: ChannelActivityTarget = { channelId: channel.id };
  if (guildId) target.guildId = guildId;
  if (!instance) {
    if (usesProjectFrame(app) && !mainActivityEligible(app, getCurrentUser()?.nsfw_allowed)) return unavailable;
    return { target, joined: false };
  }
  if (!visibleInstance(channel, instance)) return unavailable;
  const { accountId, sessionId } = useEmbeddedActivitiesStore.getState();
  const joined = isSelfActivity(instance, accountId, sessionId);
  if (!joined && instance.participants.some((p) => p.user_id === accountId)) return unavailable;
  target.instanceId = instance.composite_instance_id;
  return { target, joined, instance };
}

export function visibleInstance(channel: Channel, instance: EmbeddedActivityInstance) {
  return instance.location.channel_id === channel.id && instance.location.kind === (channel.guild_id ? "gc" : "pc") &&
    instance.location.guild_id === channel.guild_id && activityContentAllowed(instance);
}

export function sameMenuChannel(current: Channel | undefined, expected: Channel): current is Channel {
  return current === expected || !!current && !!expected.guild_id && current.guild_id === expected.guild_id &&
    current.type === expected.type && current.id === expected.id && current.name === expected.name && current.parent_id === expected.parent_id;
}

export function menuActivityInstance(app: MainActivityApplication, channel: Channel, expected: EmbeddedActivityInstance) {
  if (!sameMenuChannel(activityChannel(app, channel.id), channel)) return;
  const current = liveInstance(app.id, channel.id);
  if (current && sameActivity(current, expected) && visibleInstance(channel, current)) return current;
}

export function currentChannelActivity(app: MainActivityApplication, channel: Channel): Selection {
  return selection(app, channel, liveInstance(app.id, channel.id));
}

export function channelActivityTarget(app: MainActivityApplication, channelId: string): ChannelActivityTarget | undefined {
  const channel = activityChannel(app, channelId);
  if (channel) return currentChannelActivity(app, channel).target;
}

export function joinedActivityRoom(app: MainActivityApplication, room: MainActivityRoom): Channel | undefined {
  const channel = activityChannel(app, room.channelId);
  if (!channel || channel.guild_id !== room.guildId) return;
  const { joined, target } = currentChannelActivity(app, channel);
  if (joined && target?.instanceId === room.instanceId) return channel;
}

export function useChannelActivity(app: MainActivityApplication | undefined, channelId: string | null | undefined): Selection {
  const select = () => app && channelId ? activityChannel(app, channelId) : undefined;
  useLurkingStore((state) => state.sessionId);
  useEmbeddedActivitiesStore((state) => state.epoch);
  useExperimentStore(isEmbeddedActivityContentFilterEnabled);
  useRelationshipStore(select);
  useVoiceStateStore(select);
  const channel = useAccess(select);
  const instance = useEmbeddedActivitiesStore(() => app && channel ? liveInstance(app.id, channel.id) : undefined);
  useApplications(() => !!app && !!channel && !instance && usesProjectFrame(app));
  return app && channel ? selection(app, channel, instance) : unavailable;
}

export function activityBotAllowed(botId: string) {
  const user = getUser(botId);
  return snowflake(botId) && botId !== getCurrentUser()?.id && !isBlockedOrIgnored(botId) && (!user || user.bot === true && !user.system);
}

function botDMCommand(command: ApplicationCommand, applicationId: string) {
  return command.application_id === applicationId && command.guild_id == null && !command.nsfw &&
    command.type === PRIMARY_ENTRY_POINT && command.integration_types?.includes(USER_INSTALL) && command.contexts?.includes(BOT_DM);
}

export async function supportsActivityDM(applicationId: string, botId: string, selected?: ApplicationCommand): Promise<boolean> {
  if (applicationId === WHITEBOARD_APPLICATION_ID || !snowflake(applicationId) || !activityUser() || !activityBotAllowed(botId) ||
    selected && !botDMCommand(selected, applicationId)) return false;
  const revision = useCommandRevision.getState();
  const index = await fetchAppCommandIndex(applicationId).catch(() => undefined);
  if (!index || revision !== useCommandRevision.getState() || !activityUser() || !activityBotAllowed(botId)) return false;
  const app = index.applications.find((entry) => entry.id === applicationId);
  if (!app || app.bot_id != null && app.bot_id !== botId || app.bot && app.bot.id !== botId) return false;
  let primary: ApplicationCommand | undefined;
  for (const command of index.application_commands) {
    if (command.application_id !== applicationId || command.type !== PRIMARY_ENTRY_POINT) continue;
    if (primary) return false;
    primary = command;
  }
  return !!primary && !!botDMCommand(primary, applicationId) && (!selected ||
    primary.id === selected.id && primary.version === selected.version && primary.handler === selected.handler);
}
