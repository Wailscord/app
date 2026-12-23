import { ChannelType, type Channel, type Guild, type User } from "@/discord/types";
import { getChannel, getPrivateChannels, isVoiceChannel } from "../channel";
import { getMember } from "../member";
import { getRelationships, isBlockedOrIgnored, isFriend } from "../relationship";
import { useUserAffinities } from "../userAffinities";
import { getCurrentUserId, getUser, useUserStore } from "../user";
import { getVoiceStatesForChannel } from "../voiceState";
import { inviteLink } from "./invites";
import { sendMessage } from "./messages";
import { openPrivateChannel } from "./misc";

export interface InviteTarget {
  id: string;
  user?: User;
  group?: Channel;
  member?: boolean;
}

const spacing = 1010;
let queue: Promise<unknown> = Promise.resolve();

export function sendInviteLink({ user, group }: InviteTarget, code: string): Promise<boolean> {
  const owner = useUserStore.getState().authSession;
  const current = () => !!owner && owner === useUserStore.getState().authSession;
  const sent = queue.then(async () => {
    if (!current()) return false;
    const id = group?.id ?? (user && await openPrivateChannel(user.id, false));
    if (!id || !current()) return false;
    return await sendMessage(id, inviteLink(code)) !== null;
  }).catch(() => false);
  queue = sent.then(() => new Promise((done) => { setTimeout(done, spacing); }));
  return sent;
}

const matches = (query: string, ...names: (string | null | undefined)[]) => names.some((name) => name?.toLocaleLowerCase().includes(query));

export function inviteTargets(guild: Guild, channel: Channel | undefined, search: string, streaming: boolean): InviteTarget[] {
  const query = search.trim().toLocaleLowerCase();
  const voice = channel?.type === ChannelType.GUILD_VOICE;
  const present = new Set(voice || streaming ? getVoiceStatesForChannel(channel?.id ?? "").map((state) => state.user_id) : []);
  const known = new Set([getCurrentUserId(), ...present]);
  const rows: InviteTarget[] = [];
  function add(id: string | undefined) {
    const user = id == null || known.has(id) ? undefined : getUser(id);
    if (!user || user.bot || isBlockedOrIgnored(user.id) || !!query && !matches(query, user.username, user.global_name)) return;
    const member = !!getMember(guild.id, user.id);
    if (member && !voice && !query) return;
    known.add(user.id);
    rows.push({ id: user.id, user, member });
  }
  for (const { other_user_id } of useUserAffinities.getState().users) add(other_user_id);
  for (const room of getPrivateChannels()) {
    if (room.type === ChannelType.DM && room.last_message_id) add(room.recipient_ids?.[0] ?? room.recipients?.[0]?.id);
    else if (room.type === ChannelType.GROUP_DM && (!query || matches(query, room.name, ...(room.recipients ?? []).map((user) => user.global_name ?? user.username)))) {
      rows.push({ id: room.id, group: room });
    }
    if (!query && rows.length >= 100) return rows;
  }
  for (const { id } of getRelationships()) {
    if (isFriend(id)) add(id);
    if (!query && rows.length >= 100) break;
  }
  return rows;
}

export function voiceSuggestions(channelId: string, members: Iterable<string>, allowed: (user: User) => boolean): User[] {
  const channel = getChannel(channelId);
  if (!channel || !isVoiceChannel(channel)) return [];
  const present = new Set(getVoiceStatesForChannel(channelId).map((state) => state.user_id));
  const chance = new Map(useUserAffinities.getState().users.map((user) => [user.other_user_id, user.vc_probability ?? 0]));
  const users: User[] = [];
  for (const id of members) {
    const user = present.has(id) ? undefined : getUser(id);
    if (user && !user.bot && allowed(user)) users.push(user);
  }
  return users.sort((a, b) => (chance.get(b.id) ?? 0) - (chance.get(a.id) ?? 0)).slice(0, 5);
}
