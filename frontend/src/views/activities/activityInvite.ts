import { useMemo } from "react";
import type { MainActivityApplication, MainActivityRoom } from "@/discord/mainActivity";
import { ChannelType, RelationshipType, type Channel, type User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { AppService, DiscordService } from "@/platform/native";
import { responseInSession } from "@/stores/actions/messages";
import { openPrivateChannel } from "@/stores/actions/misc";
import { getChannel, getDMChannelId, getPrivateChannels, isPrivateChannel, isThread, useChannelStore } from "@/stores/channel";
import { canInteractInThread, channelBarrier } from "@/stores/channelAccess";
import { joinedActivityRoom, privateChannelAllowed } from "@/stores/channelActivity";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { getGuild, isLurkingGuild, useGuildStore } from "@/stores/guild";
import { useMemberStore } from "@/stores/member";
import { can } from "@/stores/permission";
import { getActivities, usePresenceStore } from "@/stores/presence";
import { getFriendNickname, getRelationship, getRelationships, isBlockedOrIgnored, isFriend, useRelationshipStore } from "@/stores/relationship";
import { getSelectedChannelId } from "@/stores/selected";
import { getCurrentUserId, getUser, useUserStore } from "@/stores/user";
import { groupInviteName, privateChannelName } from "@/utils/names";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";

export function canInviteToGame(channel: Channel, account: string) {
  if (isPrivateChannel(channel)) return privateChannelAllowed(channel, account);
  return !!channel.guild_id && !isLurkingGuild(channel.guild_id) && !channelBarrier(channel, channel.guild_id) &&
    can(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES, channel) && (!isThread(channel) || canInteractInThread(channel));
}

function destination(channel: Channel) {
  if (!isPrivateChannel(channel)) return `#${channel.name}`;
  const users = channel.recipient_ids?.map(getUser).filter((user) => user != null) ?? [];
  return groupInviteName(channel, users, getFriendNickname);
}

export function gameAudience(channel: Channel, account: string, image = false) {
  function allowed(candidate: Channel) {
    return canInviteToGame(candidate, account) && (!image || isPrivateChannel(candidate) || can(Permissions.ATTACH_FILES, candidate));
  }
  if (!allowed(channel)) return;
  const label = destination(channel);
  if (!label) return;
  const audience = { type: channel.type, guildId: channel.guild_id, recipientIds: channel.recipient_ids?.slice() };
  function current() {
    const next = getChannel(channel.id);
    return !!next && next.type === audience.type && next.guild_id === audience.guildId &&
      next.recipient_ids?.length === audience.recipientIds?.length &&
      !audience.recipientIds?.some((id, i) => id !== next.recipient_ids?.[i]) &&
      allowed(next) && destination(next) === label;
  }
  return { label, audience, current };
}

export function friendInviteReview(app: MainActivityApplication, room: MainActivityRoom, peer: string) {
  const user = getUser(peer);
  const channel = joinedActivityRoom(app, room);
  if (!user?.username || user.id === getCurrentUserId() || user.bot || user.system || !isFriend(peer) || isBlockedOrIgnored(peer) || !channel) return;
  const guild = getGuild(room.guildId);
  const group = channel.type === ChannelType.GROUP_DM;
  if (group ? channel.managed : !guild || !can(Permissions.CREATE_INSTANT_INVITE, channel)) return;
  const source = group ? privateChannelName(channel, (channel.recipient_ids ?? []).map(getUser).filter((u) => u != null)) :
    `${guild?.name} / ${channel.name}`;
  const current = () => getUser(peer) === user && isFriend(peer) && !isBlockedOrIgnored(peer) && joinedActivityRoom(app, room) === channel &&
    getGuild(room.guildId)?.name === guild?.name && (group || can(Permissions.CREATE_INSTANT_INVITE, channel));
  return { user, source, group, current };
}

function groupMembers(channel?: Channel) {
  if (!channel?.name) return;
  const members = channel.recipient_ids?.map(getUser).filter((user) => user != null) ?? [];
  return groupInviteName({ ...channel, name: undefined }, members) || undefined;
}

export interface InviteRecipient {
  key: string;
  label: string;
  detail?: string;
  user?: User;
  playing: boolean;
  channel?: Channel;
  target?: NonNullable<ReturnType<typeof gameAudience>>;
}

type Picker = "party" | "link" | "moment";

export function useRecipients(account: string, app: string, query: string, limit: number, kind: Picker) {
  const channels = useChannelStore((s) => s.v), guilds = useGuildStore((s) => s.v), members = useMemberStore((s) => s.v);
  const users = useUserStore((s) => s.v), relationships = useRelationshipStore((s) => s.v);
  const presences = usePresenceStore((s) => kind === "party" ? s.v : 0);
  return useMemo(() => partyRecipients(account, app, query, limit, kind),
    [account, app, query, limit, kind, channels, guilds, members, users, relationships, presences]);
}

export function partyRecipients(account: string, app: string, search: string, limit: number, kind: Picker = "party") {
  const query = search.trim().toLocaleLowerCase();
  const rows: InviteRecipient[] = [];
  const known = new Set<string>();
  function add(channel?: Channel, user?: User) {
    if (user && (user.id === account || user.bot || user.system || isBlockedOrIgnored(user.id))) return;
    const guild = getGuild(channel?.guild_id);
    if (channel?.guild_id && !guild) return;
    const target = channel && gameAudience(channel, account, kind === "moment");
    if (channel && !target) return;
    const label = target?.label ?? (user && (getFriendNickname(user.id) ?? user.global_name ?? user.username));
    const detail = guild?.name ?? (user ? user.username : groupMembers(channel));
    if (!label || query && !label.toLocaleLowerCase().includes(query) && !detail?.toLocaleLowerCase().includes(query)) return;
    const playing = kind === "party" && !!user && getActivities(user.id).some((a) => a.application_id === app);
    rows.push({ key: user ? `user:${user.id}` : `channel:${channel?.id}`, label, detail, user, playing, channel, target });
  }
  for (const channel of getPrivateChannels()) {
    if (channel.type === ChannelType.DM) {
      const id = channel.recipient_ids?.[0];
      if (!id || known.has(id)) continue;
      known.add(id);
      const user = getUser(id);
      if (user) add(channel, user);
    } else if (channel.type === ChannelType.GROUP_DM) add(channel);
    if (rows.length === limit) break;
  }
  if ((query || kind !== "party") && rows.length < limit) {
    for (const { id } of getRelationships()) {
      if (known.has(id) || !isFriend(id)) continue;
      const user = getUser(id);
      if (user) add(undefined, user);
      if (rows.length === limit) break;
    }
  }
  if (query && rows.length < limit) {
    for (const channel of useChannelStore.getState().channels.values()) {
      if (channel.type !== ChannelType.GUILD_TEXT && !(kind !== "party" && channel.type === ChannelType.GUILD_VOICE) &&
        !(kind === "moment" && (channel.type === ChannelType.GUILD_STAGE_VOICE || channel.type === ChannelType.GUILD_ANNOUNCEMENT || isThread(channel)))) continue;
      add(channel);
      if (rows.length === limit) break;
    }
  }
  return kind === "party" ? rows.sort((a, b) => Number(b.playing) - Number(a.playing)) : rows;
}

type Audience = NonNullable<InviteRecipient["target"]>["audience"];

export async function deliver(account: string, row: Pick<InviteRecipient, "channel" | "target" | "user" | "detail">, check: () => void,
  send: (channel: string, audience: Audience) => Promise<void>) {
  check();
  const unavailable = new Error(t("I9hCsP"));
  let { channel, target } = row;
  const { user } = row;
  if (user && (getUser(user.id) !== user || isBlockedOrIgnored(user.id))) throw unavailable;
  if (!channel && user) {
    if (!isFriend(user.id) || getDMChannelId(user.id)) throw unavailable;
    const id = await openPrivateChannel(user.id, false, "Activity Share");
    check();
    channel = getChannel(id);
    if (!isFriend(user.id) || isBlockedOrIgnored(user.id) || getDMChannelId(user.id) !== id || channel?.type !== ChannelType.DM ||
      channel.recipient_ids?.[0] !== user.id) throw unavailable;
    target = gameAudience(channel, account);
  }
  if (!channel || !target?.current() || channel.guild_id && getGuild(channel.guild_id)?.name !== row.detail) throw unavailable;
  return send(channel.id, target.audience);
}

export type PartyTarget = { channel: Channel; contextMenu?: true } | { user: User };

function peerName(id: string) {
  const user = getUser(id), relationship = getRelationship(id);
  if (!user || user.bot || user.system || isBlockedOrIgnored(id) || relationship?.is_spam_request ||
    relationship?.type === RelationshipType.INCOMING_REQUEST || relationship?.type === RelationshipType.OUTGOING_REQUEST) return;
  return getFriendNickname(id) ?? user.global_name ?? user.username;
}

function partyChat(channel: Channel | undefined) {
  return !!channel && !channel.is_message_request && !channel.is_spam && !(isPrivateChannel(channel) && channel.managed) &&
    !channel.recipient_ids?.some(id => !peerName(id));
}

export function reviewPartyInvitation(to: PartyTarget, available: (account: string, peer?: string) => boolean,
  post: (account: string, session: string, channel: string, audience: Audience) => Promise<void>) {
  const { currentUserId: account, authSession } = useUserStore.getState();
  const { sessionId, epoch } = useEmbeddedActivitiesStore.getState();
  if (!account || !authSession || !sessionId) return;
  const selected = getSelectedChannelId();
  const member = "user" in to;
  if (member ? to.user.bot || to.user.system || !snowflake(to.user.id) || to.user.id === account :
    to.contextMenu ? to.channel.type === ChannelType.DM : to.channel.id !== selected) return;
  const channel = member ? getChannel(getDMChannelId(to.user.id)) : to.channel;
  const peer = member ? to.user.id : channel?.type === ChannelType.DM ? channel.recipient_ids?.[0] : undefined;
  const user = getUser(peer);
  if (member && (user?.username !== to.user.username || user?.discriminator !== to.user.discriminator)) return;
  if (!channel && (!user || !isFriend(user.id))) return;
  if (peer && channel && (channel.type !== ChannelType.DM || channel.recipient_ids?.[0] !== peer)) return;
  const target = channel && gameAudience(channel, account);
  const label = peer ? peerName(peer) : target?.label;
  const guildName = getGuild(channel?.guild_id)?.name;
  if (!label || channel && !target || channel?.guild_id && !guildName) return;
  let submitted = false, dismissed = false;
  const current = () => {
    const session = useEmbeddedActivitiesStore.getState();
    return !dismissed && authSession === useUserStore.getState().authSession && account === session.accountId &&
      epoch === session.epoch && sessionId === session.sessionId && selected === getSelectedChannelId() && available(account, peer) &&
      (!peer || peerName(peer) === label && getUser(peer)?.username === user?.username && getUser(peer)?.discriminator === user?.discriminator) &&
      (channel ? partyChat(getChannel(channel.id)) : !!peer && isFriend(peer));
  };
  const approved = () => current() && (!channel || target?.current() && getGuild(channel.guild_id)?.name === guildName);
  if (!approved()) return;
  const check = () => { if (!current()) throw new Error(t("I9hCsP")); };
  const fail = () => showToast(t("I9hCsP"), { kind: "error" });
  const send = async () => {
    if (submitted || dismissed) return;
    submitted = true;
    if (authSession !== useUserStore.getState().authSession) {
      if (account === getCurrentUserId()) fail();
      return;
    }
    try {
      await deliver(account, { channel, target, detail: guildName, user }, check, (id, audience) => {
        if (!channel && !partyChat(getChannel(id))) throw new Error(t("I9hCsP"));
        return post(account, sessionId, id, audience);
      });
    } catch (error) {
      if (!dismissed && !(error instanceof DOMException && error.name === "AbortError") && authSession === useUserStore.getState().authSession) fail();
    }
  };
  return { label, guildName, send, current: approved, fail, dismiss: () => { dismissed = true; } };
}

export function inviteToParty(host: string, request: string, account: string, row: InviteRecipient, check: () => void) {
  return deliver(account, row, check, async (id, audience) => {
    await responseInSession(AppService.sendMainActivityInvite(host, request, id, audience));
  });
}

export function sendActivityShare(host: string, request: string, account: string, row: InviteRecipient, check: () => void, note = "") {
  return deliver(account, row, check, (id, audience) => AppService.sendMainActivityShare(host, request, id, audience, note));
}

export function sendWhiteboardMoment(lease: string, request: string, account: string, row: InviteRecipient, check: () => void, signal: AbortSignal) {
  return deliver(account, row, check, async (id, audience) => {
    await responseInSession(DiscordService.sendEmbeddedActivityMoment(account, lease, request, id, audience, signal));
  });
}
