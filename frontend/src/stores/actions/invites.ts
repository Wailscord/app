import { ChannelType, type Channel, type User } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getChannel, isForumLike, isVoiceChannel } from "../channel";
import { canEditChannel } from "../channelAccess";
import { emit } from "../dispatcher";
import { getEveryoneRole, getGuild, getRole, isJoinedGuild, isUnavailable } from "../guild";
import { getMember } from "../member";
import { can, computePermissions } from "../permission";
import { getRolePreview } from "../rolePreview";
import { useUserStore } from "../user";
import { channelInviteRules, inviteRoleAllowed, supportsChannelInvites, validInviteOptions, type ChannelInviteOptions } from "./channelInvitePolicy";
import { api, DiscordAPIError } from "./messages";
import { privatePanelSession } from "./privatePanelSession";
import { getRoleAccess } from "./roles";

export interface InviteOptions {
  max_age: number;
  max_uses: number;
  temporary: boolean;
}

export interface InviteExtras {
  flags: number;
  role_ids: string[];
  validate: string | null;
  target_type: 1 | 2;
  target_user_id: string;
  target_application_id: string;
}

export interface GuildInvite extends InviteOptions {
  code: string;
  channel: Pick<Channel, "id" | "type" | "name" | "guild_id"> | null;
  guild_id?: string;
  guild?: { id: string };
  roles?: { id: string }[];
  flags?: number;
  revoked?: boolean;
  inviter?: User;
  created_at: string;
  expires_at?: string | null;
  uses: number;
}

export function canInviteTo(guildId: string, channel: Channel | undefined): boolean {
  if (channel?.guild_id !== guildId || isUnavailable(guildId)) return false;
  const supported = channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT ||
    isVoiceChannel(channel) || isForumLike(channel);
  return supported && can(Permissions.VIEW_CHANNEL | Permissions.CREATE_INSTANT_INVITE, channel);
}

export async function createInvite(guildId: string, channelId: string, options: Partial<InviteOptions & InviteExtras>, location = "Guild Context Menu"): Promise<GuildInvite> {
  if (!canInviteTo(guildId, getChannel(channelId))) throw new Error(t("RiiKV0"));
  const invite = await api<GuildInvite>("POST", `/channels/${channelId}/invites`, options.validate === undefined ? { ...options, unique: true } : options, undefined, {
    context: { location },
  });
  if (!invite?.code || invite.channel?.id !== channelId) throw new Error(t("WB1ip6"));
  if (!canInviteTo(guildId, getChannel(channelId))) throw new Error(t("RiiKV0"));
  return invite;
}

function requireManageGuild(guildId: string) {
  if (isUnavailable(guildId) || !can(Permissions.MANAGE_GUILD, getGuild(guildId))) throw new Error(t("RW4lJz"));
}

export async function fetchGuildInvites(guildId: string): Promise<GuildInvite[]> {
  requireManageGuild(guildId);
  const invites = await api<GuildInvite[]>("GET", `/guilds/${guildId}/invites`);
  requireManageGuild(guildId);
  if (!Array.isArray(invites) || invites.some((invite) => !invite?.code)) throw new Error(t("4sILBU"));
  return invites;
}

export async function revokeInvite(guildId: string, code: string): Promise<void> {
  requireManageGuild(guildId);
  const owner = useUserStore.getState().authSession;
  await api("DELETE", `/invites/${encodeURIComponent(code)}`);
  if (owner === useUserStore.getState().authSession) emit("INVITE_DELETE", { code });
}

function requireGroupOwner(channelId: string) {
  const channel = getChannel(channelId);
  if (channel?.type !== ChannelType.GROUP_DM || channel.owner_id !== useUserStore.getState().currentUserId) throw new Error(t("RW4lJz"));
}

export async function fetchGroupInvites(channelId: string): Promise<GuildInvite[]> {
  requireGroupOwner(channelId);
  const invites = await api<GuildInvite[]>("GET", `/channels/${channelId}/invites`);
  if (!Array.isArray(invites) || invites.some((invite) => !invite?.code)) throw new Error(t("4sILBU"));
  return invites;
}

export async function revokeGroupInvite(channelId: string, code: string) {
  requireGroupOwner(channelId);
  await api("DELETE", `/invites/${encodeURIComponent(code)}`);
}

export function inviteExpiration(invite: GuildInvite): number | null {
  if (invite.expires_at) return Date.parse(invite.expires_at);
  return invite.max_age === 0 ? null : Date.parse(invite.created_at) + invite.max_age * 1000;
}

export function inviteActive(invite: GuildInvite, now = Date.now()) {
  const until = inviteExpiration(invite);
  return !invite.revoked && (until == null || until > now) && (!invite.max_uses || invite.uses < invite.max_uses);
}

export function canManageChannelInvites(guildId: string, channelId: string) {
  const channel = getChannel(channelId);
  const { currentUserId, authSession } = useUserStore.getState();
  const member = getMember(guildId, currentUserId);
  return !!authSession && !!member && !member.pending && snowflake(guildId) && snowflake(channelId) &&
    channel?.guild_id === guildId && isJoinedGuild(guildId) && !getRolePreview(guildId) &&
    supportsChannelInvites(channel) && canEditChannel(channel);
}

function validInvite(row: GuildInvite, guildId: string, channelId: string) {
  return row?.channel?.id === channelId && (row.channel.guild_id == null || row.channel.guild_id === guildId) &&
    (row.guild_id == null || row.guild_id === guildId) && (row.guild == null || row.guild.id === guildId) &&
    typeof row.code === "string" && /^[\w-]{1,128}$/.test(row.code) && Number.isInteger(row.uses) && row.uses >= 0 &&
    Number.isInteger(row.max_uses) && row.max_uses >= 0 && Number.isInteger(row.max_age) && row.max_age >= 0 &&
    (!row.inviter || typeof row.inviter.username === "string") &&
    (row.roles == null || Array.isArray(row.roles) && row.roles.every((role) => snowflake(role?.id)));
}

export function channelInviteSession(guildId: string, channelId: string, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && canManageChannelInvites(guildId, channelId));
  const path = `/channels/${channelId}/invites`;
  const known = new Map<string, GuildInvite>();
  let revision = 0;
  let writing = false;

  let denied = false;
  function failed(error: unknown): never {
    if (error instanceof DiscordAPIError && [401, 403, 404].includes(error.status)) {
      known.clear();
      denied = true;
    }
    throw error;
  }

  async function list() {
    const read = ++revision;
    const rows = await session.request<GuildInvite[]>("GET", path).catch((error) => {
      if (read !== revision) throw error;
      return failed(error);
    });
    session.assertCurrent();
    if (writing || read !== revision) throw new DOMException("Superseded invite list", "AbortError");
    if (!Array.isArray(rows) || rows.some((row) => !validInvite(row, guildId, channelId))) throw new Error(t("4sILBU"));
    known.clear();
    denied = false;
    const now = Date.now();
    for (const row of rows) if (inviteActive(row, now)) known.set(row.code, row);
    return Array.from(known.values());
  }

  function beginWrite() {
    session.assertCurrent();
    if (writing || denied) throw new DOMException("Invite changes unavailable", "AbortError");
    writing = true;
    revision++;
  }

  async function create(options: ChannelInviteOptions, initial = false) {
    const { max_age, max_uses, temporary, flags = 0, role_ids } = options;
    const body = { max_age, max_uses, temporary, flags, ...(initial ? { validate: null } : {}),
      ...(role_ids?.length ? { role_ids: [...role_ids] } : {}) };
    function check() {
      const current = getChannel(channelId);
      const guild = getGuild(guildId);
      if (!current || !guild || !can(Permissions.CREATE_INSTANT_INVITE, current) ||
        !validInviteOptions(body, channelInviteRules(guild, current, getEveryoneRole(guildId), computePermissions(guild)))) {
        throw new Error(t("RiiKV0"));
      }
      if (body.role_ids) {
        const access = getRoleAccess(guildId);
        if (!body.role_ids.every((id) => inviteRoleAllowed(access, getRole(guildId, id)))) throw new Error(t("RW4lJz"));
      }
    }
    beginWrite();
    try {
      const invite = await session.request<GuildInvite>("POST", path, body, undefined, check, { location: "Settings Invite" }).catch(failed);
      session.assertCurrent();
      check();
      if (!validInvite(invite, guildId, channelId) || !inviteActive(invite)) throw new Error(t("WB1ip6"));
      known.set(invite.code, invite);
      return invite;
    } finally { writing = false; }
  }

  async function revoke(invite: GuildInvite) {
    const code = invite.code;
    function check() {
      if (known.get(code) !== invite || !validInvite(invite, guildId, channelId) || !inviteActive(invite)) throw new Error(t("RW4lJz"));
    }
    beginWrite();
    try {
      await session.request("DELETE", `/invites/${encodeURIComponent(code)}`, undefined, undefined, check).catch(failed);
      session.assertCurrent();
      known.delete(code);
      emit("INVITE_DELETE", { code, guild_id: guildId, channel_id: channelId });
    } finally { writing = false; }
  }

  return { list, create, revoke, get denied() { return denied; } };
}

export const inviteLink = (code: string) => `https://discord.gg/${code}`;
