import type { User } from "@/discord/types";
import { DiscordService } from "@/platform/native";
import { channelPath, getRoute, navigate } from "@/router";
import { responseInSession } from "@/stores/actions/messages";
import { discordInboxId } from "@/stores/channel";
import { emit } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { getSelectedChannelId } from "@/stores/selected";
import { getCurrentUser, useUserStore } from "@/stores/user";

const unreadUrgent = 1 << 13;
const inFlight = new WeakSet<object>();

export function hasUrgentMessages(user: User | undefined) {
  return (((user?.flags ?? 0) | (user?.public_flags ?? 0)) & unreadUrgent) !== 0;
}

interface Inbox {
  owner: string;
  auth: { hash: string };
  generation: number;
  channel: string;
}

function current(inbox: Inbox) {
  const user = useUserStore.getState(), gateway = useLurkingStore.getState();
  return user.currentUserId === inbox.owner && user.authSession === inbox.auth && gateway.connected &&
    gateway.generation === inbox.generation && hasUrgentMessages(getCurrentUser()) && discordInboxId() === inbox.channel;
}

export function openUrgentInbox(inbox: Inbox) {
  if (current(inbox)) navigate(channelPath(null, inbox.channel));
}

export async function acknowledgeUrgentInbox(inbox: Inbox) {
  const route = getRoute();
  if (route.name !== "channel" || route.guildId !== null || route.channelId !== inbox.channel || getSelectedChannelId() !== inbox.channel ||
    inFlight.has(inbox.auth) || !current(inbox)) return;
  const before = Number(getCurrentUser()?.flags);
  if (!Number.isSafeInteger(before) || before < 0 || !(before & unreadUrgent)) return;
  const flags = before - unreadUrgent;
  inFlight.add(inbox.auth);
  try {
    const { body } = await responseInSession(DiscordService.request<User>("PATCH", "/users/@me", null, { flags }));
    if (body?.id === inbox.owner && body.flags === flags && current(inbox) && Number(getCurrentUser()?.flags) === before) {
      emit("USER_UPDATE", { id: inbox.owner, flags });
    }
  } finally {
    inFlight.delete(inbox.auth);
  }
}
