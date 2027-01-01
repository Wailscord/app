import type { MemberActivityEntry } from "@/discord/memberActivity";
import { ChannelType } from "@/discord/types";
import type { SendMessageInput } from "../types";
import { orbitApp } from "./fixtures/channelActivity";
import { PRESENCES } from "./fixtures/presences";
import { ME, U } from "./fixtures/users";
import type { MockState } from "./state";
import { MINUTE, NOW, sf } from "./util";

const enabled = new URLSearchParams(globalThis.location?.search).has("memberActivity");
const hidden = new WeakSet<MockState>();
export function setMemberActivityHidden(state: MockState, value: boolean) {
  if (value) hidden.add(state);
  else hidden.delete(state);
}

const card = (i: number, user: { id: string }, live = false) => ({
  id: sf(NOW - i * MINUTE), author_id: user.id, author_type: 1 as const, participants: [user.id],
  traits: live ? [{ type: 3, is_live: true }] : [{ type: 4, range: 1 }, { type: 2, duration_seconds: 12_804 }],
});

export const memberActivity = (): MemberActivityEntry[] => enabled ? activityEntries() : [];

export function recentActivity(userId: string): MemberActivityEntry[] {
  if (userId !== U.nova.id && userId !== ME.id) return [];
  return activityEntries().filter((entry) => entry.content_type !== 6 && !entry.traits.some(({ is_live }) => is_live) || entry.content_type === 5)
    .map((entry) => ({ ...entry, author_id: userId, participants: [userId], traits: entry.traits.filter(({ type }) => type !== 3) }));
}

function activityEntries(): MemberActivityEntry[] {
  const game = PRESENCES.get(U.nova.id)?.activities.find((a) => a.type === 0);
  const artist = { name: "Marconi Union", external_id: "5sgM5gGq4pS7Bf4WUk4nPh" };
  const media = { title: "Weightless", media_type: 1, provider: 1, artists: [artist], external_id: "6kkwzB6hXLIONkEk9JciA6",
    parent_title: "Weightless (Ambient Transmission Vol. 2)", external_parent_id: "0QHz0r3G8iJ3Mp3cQwG4Fx" };
  return [
    { ...card(1, U.juno, true), content_type: 1, extra: { application_id: "412349175045914625", game_name: "Celeste" } },
    { ...card(3, U.lena, true), content_type: 5, extra: { entries: [{ media }] } },
    { ...card(5, U.nova, true), content_type: 1, extra: { application_id: game?.application_id ?? orbitApp.id, game_name: game?.name ?? orbitApp.name } },
    { ...card(7, U.kai, true), content_type: 1, extra: { application_id: "777000000000000064", game_name: "Super Mario 64" } },
    { ...card(12, U.ada), content_type: 8, extra: { application_id: orbitApp.id, activity_name: orbitApp.name } },
    { ...card(15, U.milo), content_type: 2, extra: { application_id: "981509069309354054", media_title: "Frieren", media_subtitle: "The Journey's End" } },
    { ...card(30, U.lena), content_type: 6, traits: [{ type: 4, range: 1 }, { type: 12, count: 21 }], extra: { media, artist } },
    { ...card(40, U.juno), content_type: 3, extra: { application_id: "412349175045914625", game_name: "Celeste" } },
  ];
}

export function validActivityReply(state: MockState, channelId: string, input: SendMessageInput) {
  const entry = input.content_inventory_entry?.unverified_content;
  const source = !input.source_channel_id || state.guildOf.get(input.source_channel_id);
  const channel = state.channels.get(channelId);
  if (hidden.has(state) || !entry || !source || !channel || !memberActivity().some((row) => row.id === entry.id && row.author_id === entry.author_id)) return false;
  if (channelId === input.source_channel_id) return channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT;
  const recipients = channel.recipient_ids ?? channel.recipients?.map((u) => u.id);
  return channel.type === ChannelType.DM && recipients?.length === 1 && recipients[0] === entry.author_id;
}
