import type { Activity, Channel, Guild, User, VoiceState } from "@/discord/types";
import { getChannel } from "@/stores/channel";
import { getGuild } from "@/stores/guild";
import { can } from "@/stores/permission";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { getUser } from "@/stores/user";
import { getDiscoverableVoiceState, getVoiceStatesForChannel } from "@/stores/voiceState";
import { Permissions } from "@/utils/permissions";
import { displayActivities, isSpotify } from "@/views/members/activity";
import type { FriendRow } from "./filter";

export interface PartyActivity { activity: Activity; host: FriendRow; players: User[] }
export interface PartyStream { state: VoiceState; user: User; activity?: Activity }
export interface Party {
  id: string;
  friends: FriendRow[];
  members: User[];
  voice?: { channel: Channel; guild: Guild; members: User[] };
  activities: PartyActivity[];
  streams: PartyStream[];
}

function voiceRoom(userId: string) {
  const channel = getChannel(getDiscoverableVoiceState(userId)?.channel_id);
  const guild = getGuild(channel?.guild_id);
  if (channel && guild && can(Permissions.VIEW_CHANNEL, channel)) return { channel, guild };
}

const gameKey = ({ application_id, name }: Activity) => application_id ?? name;

function buildParty(id: string, friends: FriendRow[]): Party {
  const members = friends.map((row) => row.user);
  const activities: PartyActivity[] = [];
  const streams: PartyStream[] = [];
  const room = voiceRoom(friends[0].user.id);
  for (const host of friends) {
    const activity = displayActivities(host.activities)[0] as Activity | undefined;
    const state = getDiscoverableVoiceState(host.user.id);
    if (state?.self_stream && room && state.channel_id === room.channel.id) streams.push({ state, user: host.user, activity });
    if (!activity || activities.some((other) => gameKey(other.activity) === gameKey(activity))) continue;
    const players = friends.filter((row) => row.activities.some((other) => gameKey(other) === gameKey(activity)));
    activities.push({ activity, host, players: players.map((row) => row.user) });
  }
  let voice: Party["voice"];
  if (room && room.channel.id !== room.guild.afk_channel_id) {
    const present = getVoiceStatesForChannel(room.channel.id).flatMap((state) => {
      const user = getUser(state.user_id);
      return user ? [user] : [];
    });
    const known = new Set(members.map((user) => user.id));
    for (const user of present) if (!known.has(user.id)) members.push(user);
    voice = { ...room, members: present };
  }
  const started = ({ activity }: PartyActivity) => activity.timestamps?.start ?? activity.created_at ?? 0;
  activities.sort((a, b) => started(b) - started(a) || (a.activity.name ?? "").localeCompare(b.activity.name ?? ""));
  return { id, friends, members, voice, activities, streams };
}

const names = (party: Party) => party.friends.map((row) => row.user.username.toLowerCase()).join(" ");
const spotifyOnly = ({ activities }: Party) => activities.some(({ activity }) => isSpotify(activity));

export function activeParties(rows: readonly FriendRow[]): Party[] {
  const groups = new Map<string, FriendRow[]>();
  for (const row of rows) {
    if (row.relationship.type !== 1 || row.user.bot) continue;
    const room = voiceRoom(row.user.id);
    const activity = displayActivities(row.activities)[0] as Activity | undefined;
    const id = room ? `channel-${room.channel.id}` : activity?.party?.id ? `party-${activity.party.id}` : `user-${row.user.id}`;
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  const parties: Party[] = [];
  for (const [id, friends] of groups) {
    const party = buildParty(id, friends);
    if ((party.voice || party.activities.length || party.streams.length) && !party.members.some((user) => isBlockedOrIgnored(user.id))) parties.push(party);
  }
  return parties.sort((a, b) => Number(b.members.length > 1) - Number(a.members.length > 1) || Number(b.streams.length > 0) - Number(a.streams.length > 0) ||
    Number(!!b.voice) - Number(!!a.voice) || Number(b.activities.length > 0) - Number(a.activities.length > 0) ||
    Number(spotifyOnly(a)) - Number(spotifyOnly(b)) || (names(a) < names(b) ? -1 : 1));
}
