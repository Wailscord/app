import { ChannelType, type Channel, type Guild, type Role, type User } from "@/discord/types";
import { inviteReference } from "@/discord/inviteLinks";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import { snowflake } from "@/utils/snowflake";
import { getChannel, isArchivedThread, isInterviewChannel, isListedConversation, isModeratorReportChannel, isPrivateChannel, SPOILER_CHANNEL } from "../channel";
import { can } from "../permission";
import { Permissions } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { setForumOptions } from "../forum";
import { canAddInviter, friendInviter } from "../friendInvites";
import { inviteVoiceTarget } from "../voiceInvites";
import { inviteEvent } from "../eventInvites";
import type { ScheduledEvent } from "../events";
import { getGuild, isJoinedGuild } from "../guild";
import { useLurkingStore } from "../lurking";
import { isBlockedOrIgnored } from "../relationship";
import { resolveForProfile } from "../resolvedInvites";
import { getCurrentUser, getCurrentUserId, useUserStore } from "../user";
import { getGuildExperimentBucket } from "../experiments";
import { channelSettingsForm, type ChannelDraft, voiceThreadExperiment } from "./channelSettings";
import { writeAppChannel } from "./appChannels";
import { writeVoiceApp } from "./voiceApps";
import { canEditChannel, channelVisibilityLocked } from "../channelAccess";
import { communityEmojiBody } from "./guildExpressions";
import { blankPreset, type GuildPreset } from "./guildPresets";
import { sharedTemplatePath } from "./guildTemplates";
import { recordInviteRequest, useScreeningStore, type ApplicationGuild, type JoinRequest } from "./memberScreening";
import { api, requestInSession, responseInSession, sendInSession } from "./messages";
import { surveyAction } from "../surveys";

export type InviteRole = Pick<Role, "id" | "name" | "color" | "position" | "colors" | "icon" | "unicode_emoji">;
export interface GuildProfileData extends Omit<GuildProfile, "icon"> {
  icon_hash?: string | null;
  custom_banner_hash?: string | null;
  online_count?: number;
}

export interface Invite {
  code: string;
  inviter?: User;
  flags?: number;
  type?: number;
  target_type?: number;
  target_user?: Partial<User> & Pick<User, "id">;
  target_application?: { id: string; name?: string; icon?: string | null };
  message?: string;
  guild?: ApplicationGuild;
  guild_id?: string;
  join_request?: JoinRequest;
  show_verification_form?: boolean;
  is_nickname_changeable?: boolean;
  channel?: Pick<Channel, "id" | "type" | "name" | "guild_id" | "icon" | "recipients" | "recipient_ids" | "parent_id" | "flags">;
  roles?: InviteRole[] | null;
  profile?: GuildProfileData | null;
  approximate_member_count?: number;
  approximate_presence_count?: number;
  guild_scheduled_event?: Partial<ScheduledEvent> & Pick<ScheduledEvent, "id">;
  expires_at?: string | null;
  state?: string;
}

type ServerLayout = Pick<GuildPreset, "code" | "channels" | "system_channel_id" | "roles">;

export async function createGuild(name: string, layout: ServerLayout | string = blankPreset, icon: string | null = null): Promise<Guild> {
  const account = getCurrentUserId();
  if (!account) throw new Error(t("RW4lJz"));
  const body = { name: name.trim(), icon };
  if (body.name.length < 2 || body.name.length > 100) throw new Error(t("ONSqYd", { min: 2, max: 100 }));
  const guild = typeof layout === "string"
    ? await api<Guild>("POST", sharedTemplatePath(layout), body)
    : await api<Guild>("POST", "/guilds", {
      ...body, channels: layout.channels, system_channel_id: layout.system_channel_id,
      roles: layout.roles, guild_template_code: layout.code,
    });
  if (account !== getCurrentUserId()) throw new DOMException("The Discord session changed", "AbortError");
  if (typeof layout !== "string") surveyAction("guild_created");
  if (typeof layout === "string") emit("GUILD_TEMPLATE_ACCEPT_SUCCESS", layout);
  if (!getGuild(guild.id)) emit("GUILD_CREATE", guild);
  return guild;
}

export interface DiscoverableGuild extends Pick<Guild, "id" | "name" | "icon" | "banner" | "discovery_splash" | "splash" | "description" | "vanity_url_code" | "member_count"> {
  features?: string[];
  approximate_member_count?: number;
  approximate_presence_count?: number;
  presence_count?: number;
}

export interface GuildProfile extends DiscoverableGuild {
  visibility?: number;
  tag?: string | null;
  badge_hash?: string | null;
  brand_color_primary?: string | null;
  premium_tier?: number;
  premium_subscription_count?: number;
  traits?: { position: number; label: string; emoji_id?: string | null; emoji_name?: string | null }[];
  game_application_ids?: string[];
  game_activity?: Record<string, { activity_score: number; activity_level?: number }>;
}

const profileLoads = new Map<string, object>();

export async function fetchGuildProfile(id: string): Promise<GuildProfile> {
  if (!snowflake(id)) throw new Error(t("4sILBU"));
  const { authSession } = useUserStore.getState();
  const { generation } = useLurkingStore.getState();
  const token = {};
  profileLoads.set(id, token);
  try {
    const profile = await api<GuildProfileData>("GET", `/guilds/${id}/profile`);
    if (authSession !== useUserStore.getState().authSession || generation !== useLurkingStore.getState().generation) {
      throw new DOMException("The Discord session changed", "AbortError");
    }
    if (profile?.id !== id || !profile.name) throw new Error(t("4sILBU"));
    if (profileLoads.get(id) === token) emit("GUILD_PROFILE_FETCH_SUCCESS", {
      guildId: id, memberCount: profile.member_count ?? profile.approximate_member_count, onlineCount: profile.online_count,
    });
    return guildProfile(profile);
  } finally {
    if (profileLoads.get(id) === token) profileLoads.delete(id);
  }
}

function guildProfile(profile: GuildProfileData): GuildProfile {
  return {
    ...profile,
    icon: profile.icon_hash ?? null,
    discovery_splash: profile.features?.includes("DISCOVERABLE") ? profile.custom_banner_hash : null,
    approximate_presence_count: profile.online_count,
  };
}

export function inviteProfile({ guild, profile, approximate_member_count, approximate_presence_count }: Invite): GuildProfile | undefined {
  if (!guild || !snowflake(guild.id) || !guild.name) return;
  if (profile) return profile.id === guild.id && profile.name ? guildProfile(profile) : undefined;
  return {
    ...guild,
    approximate_member_count: guild.approximate_member_count ?? approximate_member_count,
    approximate_presence_count: guild.approximate_presence_count ?? approximate_presence_count,
  };
}

export function canOpenInvitedGroup(channel: Channel): boolean {
  if (channel.type !== ChannelType.GROUP_DM || !snowflake(channel.id) || channel.guild_id != null || channel.parent_id != null ||
    !isListedConversation(channel) || isInterviewChannel(channel) || ((channel.flags ?? 0) & (1 << 9))) return false;
  const { recipient_ids: ids, recipients } = channel;
  if (ids != null && (!Array.isArray(ids) || ids.some((id) => !snowflake(id) || isBlockedOrIgnored(id)))) return false;
  if (recipients == null) return true;
  return Array.isArray(recipients) && recipients.every((peer) => snowflake(peer?.id) && !isBlockedOrIgnored(peer.id) &&
    (!ids || ids.includes(peer.id)));
}

function validRoles(roles: InviteRole[], guildId: string): boolean {
  if (!Array.isArray(roles)) return false;
  const seen = new Set<string>();
  for (const role of roles) {
    if (!snowflake(role?.id) || role.id === guildId || seen.has(role.id) || typeof role.name !== "string" || !role.name ||
      !Number.isInteger(role.position) || !Number.isInteger(role.color) || role.color < 0 || role.color > 0xffffff) return false;
    seen.add(role.id);
  }
  return true;
}

export function usableInvite(invite: Invite): boolean {
  const { guild, guild_id, channel, type, roles, profile } = invite;
  if (((invite.flags ?? 0) & 1) && !inviteVoiceTarget(invite)) return false;
  if (invite.state != null && invite.state !== "RESOLVED" || invite.expires_at != null && !(Date.parse(invite.expires_at) > Date.now()) ||
    (channel && (!snowflake(channel.id) || !Number.isInteger(channel.type)))) return false;
  if (guild) return snowflake(guild.id) && (type == null || type === 0) && (!profile || profile.id === guild.id) &&
    (guild_id == null || guild_id === guild.id) && (channel?.guild_id == null || channel.guild_id === guild.id) &&
    (!channel || !isPrivateChannel(channel)) && (!roles || validRoles(roles, guild.id));
  if (!channel || channel.type === ChannelType.DM) {
    const inviter = friendInviter(invite);
    return !!inviter && !isBlockedOrIgnored(inviter.id);
  }
  if (type != null && type !== 1 || guild_id != null || profile || roles?.length || invite.target_type != null ||
    !canOpenInvitedGroup(channel)) return false;
  const local = getChannel(channel.id);
  return !local || canOpenInvitedGroup(local);
}

export function sameInviteTarget(a: Invite, b: Invite): boolean {
  if (a.code !== b.code || a.guild?.id !== b.guild?.id || a.target_type !== b.target_type ||
    a.target_application?.id !== b.target_application?.id || a.target_user?.id !== b.target_user?.id ||
    a.guild_scheduled_event?.id !== b.guild_scheduled_event?.id || (((a.flags ?? 0) ^ (b.flags ?? 0)) & 9) ||
    !usableInvite(a) || !usableInvite(b)) return false;
  const inviter = friendInviter(a);
  if (inviter) {
    const next = friendInviter(b);
    return next?.id === inviter.id && next.username === inviter.username && next.discriminator === inviter.discriminator &&
      (!a.channel || a.channel.id === b.channel?.id);
  }
  if (a.channel?.id !== b.channel?.id || a.channel?.type !== b.channel?.type) return false;
  const event = inviteEvent(a);
  if (event && !inviteEvent(b, event.target)) return false;
  if (!a.roles?.length) return !b.roles?.length;
  return a.roles.length === b.roles?.length && a.roles.every((role) => b.roles?.some((other) => other.id === role.id && other.name === role.name));
}

export interface InviteActivity {
  applicationId: string;
  channelId: string;
  guildId: string;
  channelType: number;
}

export function inviteActivity(invite: Invite, code: string, expected?: InviteActivity): InviteActivity | undefined {
  if (invite?.target_type !== 2 || typeof code !== "string" || invite.code !== code || !/^[\w-]{1,128}$/.test(code) ||
    (invite.type != null && invite.type !== 0) || (invite.state != null && invite.state !== "RESOLVED") ||
    (invite.expires_at != null && !(typeof invite.expires_at === "string" && Date.parse(invite.expires_at) > Date.now()))) return;
  const applicationId = invite.target_application?.id;
  const guildId = invite.guild?.id;
  const channel = invite.channel;
  if (!snowflake(applicationId) || !snowflake(guildId) || !channel || !snowflake(channel.id) ||
    (invite.guild_id !== undefined && invite.guild_id !== guildId) || (channel.guild_id !== undefined && channel.guild_id !== guildId) ||
    (channel.type !== ChannelType.GUILD_TEXT && channel.type !== ChannelType.GUILD_VOICE && channel.type !== ChannelType.GUILD_SPACE)) return;
  if (expected && (expected.applicationId !== applicationId || expected.guildId !== guildId ||
    expected.channelId !== channel.id || expected.channelType !== channel.type)) return;
  return expected ?? { applicationId, guildId, channelId: channel.id, channelType: channel.type };
}

export class InviteUnusable extends Error {
  constructor() { super(t("kux01N")); }
}

export class InviteApprovalRequired extends Error {
  constructor(readonly invite: Invite) { super(t("kux01N")); }
}

export async function previewInvite(input: string, eventId?: string): Promise<Invite> {
  const reference = inviteReference(input.trim());
  if (!reference || (eventId !== undefined && !snowflake(eventId)) ||
    (reference.eventId && eventId && reference.eventId !== eventId)) throw new InviteUnusable();
  const code = reference.code;
  const expectedEvent = eventId ?? reference.eventId;
  const resolved = responseInSession(DiscordService.resolveInvite<Invite>(code, input, expectedEvent));
  return resolveForProfile(code, resolved.then(({ body }) => {
    if (!body || (body.code !== undefined && body.code !== code) ||
      (expectedEvent !== undefined && body.guild_scheduled_event?.id !== expectedEvent) ||
      ((body.target_type === 2 || body.target_application != null) && !inviteActivity(body, code)) ||
      (body.target_type === 1 && !inviteVoiceTarget(body))) throw new InviteUnusable();
    return body.code === undefined ? { ...body, code } : body;
  }));
}

export async function joinInvite(
  input: string, expectedGuildId?: string, expectedGroupId?: string,
  approval?: { invite: Invite; fromMessage?: boolean; assertCurrent(): void },
): Promise<Invite> {
  const { currentUserId: account, authSession } = useUserStore.getState();
  const { generation, sessionId } = useLurkingStore.getState();
  function assertCurrent() {
    approval?.assertCurrent();
    const gateway = useLurkingStore.getState();
    if (account !== getCurrentUserId() || authSession !== useUserStore.getState().authSession ||
      generation !== gateway.generation || sessionId !== gateway.sessionId) throw new DOMException("The Discord session changed", "AbortError");
  }
  assertCurrent();
  const invite = await previewInvite(input, approval?.invite.guild_scheduled_event?.id);
  assertCurrent();
  const { code } = invite;
  const groupId = !invite.guild && invite.channel?.type === ChannelType.GROUP_DM ? invite.channel.id : undefined;
  if (!usableInvite(invite) ||
    (expectedGuildId != null && invite.guild?.id !== expectedGuildId) ||
    (expectedGroupId != null && groupId !== expectedGroupId)) {
    throw new InviteUnusable();
  }
  const approved = approval?.invite;
  if (approved && !sameInviteTarget(approved, invite)) throw new InviteUnusable();
  const activity = approved && inviteActivity(approved, code);
  const inviter = friendInviter(invite);
  const voice = inviteVoiceTarget(invite);
  const event = inviteEvent(invite);
  if (inviter || voice || event || invite.target_type === 2 || invite.roles?.length) {
    if (!account || !authSession || !sessionId) throw new InviteUnusable();
    if (!approval) throw new InviteApprovalRequired(invite);
    if (inviter && !canAddInviter(inviter.id)) throw new InviteUnusable();
    if (invite.target_type === 2 && (!activity || !inviteActivity(invite, code, activity))) throw new InviteUnusable();
  }
  const previous = invite.guild && useScreeningStore.getState().requests.get(invite.guild.id);
  const joining = invite.guild && !isJoinedGuild(invite.guild.id) && !voice?.guest;
  const accepted = await sendInSession(({ captcha }) => DiscordService.acceptInvite<Invite>(code, {
    location: approval?.fromMessage ? "Invite Button Embed" : "Join Guild",
    location_guild_id: invite.guild?.id,
    location_channel_id: invite.channel?.id,
    location_channel_type: invite.channel?.type,
    invite_guild_scheduled_event_id: activity ? undefined : invite.guild_scheduled_event?.id,
  }, captcha), assertCurrent);
  assertCurrent();
  if (activity) {
    if (!approved || !inviteActivity(approved, code, activity) || !inviteActivity(invite, code, activity) ||
      !inviteActivity(accepted.body, code, activity)) throw new InviteUnusable();
  } else if (accepted.body?.target_type === 2 || accepted.body?.target_application != null ||
    (accepted.body?.code !== undefined && accepted.body.code !== code)) throw new InviteUnusable();
  const result = accepted.body ? { ...invite, ...accepted.body } : invite;
  if (!sameInviteTarget(invite, result)) throw new InviteUnusable();
  if (result.guild && accepted.body?.join_request) recordInviteRequest(result.guild, code, accepted.body.join_request, previous);
  if (joining && result.guild && !result.join_request && !result.show_verification_form) {
    emit("GUILD_ONBOARDING_START", { guildId: result.guild.id });
  }
  return result;
}

function checkedSettings(channelId: string, draft: ChannelDraft) {
  const current = getChannel(channelId);
  if (!current?.guild_id || !canEditChannel(current) || isModeratorReportChannel(current)) throw new Error(t("RW4lJz"));
  const guildId = current.guild_id, guild = getGuild(guildId), user = getCurrentUser();
  const parent = getChannel(current.parent_id);
  const staff = (((user?.flags ?? 0) | (user?.public_flags ?? 0)) & 1) !== 0;
  const { patch, dirty, valid, thread } = channelSettingsForm(current, draft, parent, guild,
    getGuildExperimentBucket(guildId, voiceThreadExperiment) === 1, staff);
  if (!valid) throw new Error(t("4P+Xgt"));
  const changesVisibility = patch.nsfw != null || (patch.flags != null && ((patch.flags ^ (current.flags ?? 0)) & SPOILER_CHANNEL) !== 0);
  const assertWritable = () => {
    if (!canEditChannel(current) || changesVisibility && (channelVisibilityLocked(current) || patch.nsfw && getCurrentUser()?.nsfw_allowed === false) ||
      thread && patch.rate_limit_per_user != null && !can(Permissions.MANAGE_THREADS, parent) ||
      thread && patch.name != null && current.owner_id === getCurrentUserId() && !can(Permissions.SEND_MESSAGES, current)) {
      throw new Error(t("RW4lJz"));
    }
    if (getChannel(channelId) !== current || getGuild(guildId) !== guild || user !== getCurrentUser() ||
      thread && getChannel(current.parent_id) !== parent) throw new DOMException(t("4P+Xgt"), "AbortError");
  };
  return { current, guildId, patch, dirty, thread, assertWritable };
}

export async function saveChannel(channelId: string, draft: ChannelDraft): Promise<void> {
  let edit = checkedSettings(channelId, draft);
  if (!edit.dirty) return;
  const path = `/channels/${channelId}`;
  if (edit.thread && isArchivedThread(edit.current)) {
    const { body } = await requestInSession<Channel>("PATCH", path, { archived: false }, undefined, undefined, undefined, edit.assertWritable);
    if (body.id !== channelId || body.guild_id !== edit.guildId || isArchivedThread(body)) throw new Error(t("4P+Xgt"));
    if (getChannel(channelId) === edit.current) emit("THREAD_UPDATE", body);
    edit = checkedSettings(channelId, draft);
    if (edit.guildId !== body.guild_id || !edit.thread || isArchivedThread(edit.current)) throw new Error(t("4P+Xgt"));
    if (!edit.dirty) return;
  }
  const { current, guildId, patch, thread, assertWritable } = edit;
  if (draft.voiceApp) return writeVoiceApp(draft.voiceApp, current, patch, assertWritable);
  const body = patch.default_reaction_emoji
    ? { ...patch, default_reaction_emoji: communityEmojiBody(guildId, patch.default_reaction_emoji) }
    : patch;
  const channel = patch.application_id && draft.application
    ? await writeAppChannel(draft.application, { guildId, channelId, editing: true }, patch, assertWritable)
    : (await requestInSession<Channel>("PATCH", path, body, undefined, undefined, undefined, assertWritable)).body;
  if (channel.id !== channelId || channel.guild_id !== guildId || channel.type !== (patch.type ?? current.type)) throw new Error(t("4P+Xgt"));
  if (!canEditChannel(current)) return;
  if (getChannel(channelId) === current) emit(thread ? "THREAD_UPDATE" : "CHANNEL_UPDATE", channel);
  if (patch.default_forum_layout != null) setForumOptions(channelId, { layout: undefined });
}
