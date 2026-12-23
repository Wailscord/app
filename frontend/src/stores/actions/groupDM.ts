import { announce } from "@/components/common/announce";
import { ChannelType, type Channel, type User } from "@/discord/types";
import { hasNitroPerk } from "@/discord/nitroPerk";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { murmurhash3 } from "@/utils/murmurhash";
import { userName } from "@/utils/names";
import { getChannel, getPrivateChannels, isListedConversation } from "../channel";
import { emit } from "../dispatcher";
import { getUserExperimentBucket } from "../experiments";
import { isFriend } from "../relationship";
import { getCurrentUser, getUser, useUserStore } from "../user";
import { inviteLink } from "./invites";
import { api, sendMessage } from "./messages";
import { openPrivateChannel } from "./misc";
import { updateGroupDM } from "./people";
import { surveyAction } from "../surveys";

const longInvites = murmurhash3("2026-02-longer-group-dm-invites");
const LOCATION = "Group DM";

export function groupMemberLimit(user = getCurrentUser()) {
  return ((user?.flags ?? user?.public_flags ?? 0) & 1) || hasNitroPerk(user, 38) ? 25 : 10;
}

export const groupInviteAge = () => getUserExperimentBucket(longInvites) === 1 ? 2_419_200 : 86_400;

export function createGroupInvite(channelId: string) {
  return api<{ code: string }>("POST", `/channels/${channelId}/invites`, { max_age: groupInviteAge() }, undefined, { context: { location: LOCATION } });
}

const recipientsOf = (channel: Channel) => channel.recipient_ids ?? channel.recipients?.map((user) => user.id) ?? [];
const sorted = (ids: readonly string[]) => [...ids].sort().join();

export function matchingGroups(ids: readonly string[]) {
  const wanted = sorted(ids);
  return getPrivateChannels().filter((channel) => channel.type === ChannelType.GROUP_DM && isListedConversation(channel) &&
    sorted(recipientsOf(channel)) === wanted);
}

export function splitRecipients(ids: readonly string[]) {
  const friends: string[] = [], invited: string[] = [];
  for (const id of ids) (isFriend(id) ? friends : invited).push(id);
  return { friends, invited };
}

function owner() {
  const session = useUserStore.getState().authSession;
  return () => { if (useUserStore.getState().authSession !== session) throw new DOMException("The Discord session changed", "AbortError"); };
}

function inviteResult(users: User[], key: "wWp/+6" | "gztrTs") {
  const [first, second] = users.map(userName);
  return t(key, { inviteCount: users.length, username1: first, username2: second ?? "", remaining: Math.max(0, users.length - 2) });
}

async function inviteOthers(channelId: string, ids: readonly string[], check: () => void) {
  const users = ids.map(getUser).filter((user): user is User => user != null && !user.bot);
  if (!users.length) return;
  const sent: User[] = [], failed: User[] = [];
  try {
    const { code } = await createGroupInvite(channelId);
    for (const user of users) {
      check();
      try {
        const dm = await openPrivateChannel(user.id, false);
        check();
        const message = await sendMessage(dm, inviteLink(code), { location: LOCATION });
        (message ? sent : failed).push(user);
      } catch { failed.push(user); }
    }
    check();
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    showToast(t("iRntUl"), { kind: "error" });
    return;
  }
  if (failed.length) showToast(inviteResult(failed, "wWp/+6"), { kind: "error" });
  else showToast(inviteResult(sent, "gztrTs"), { kind: "success" });
}

async function openGroup(path: string, body: Record<string, unknown>, location: string, check: () => void) {
  const channel = await api<Channel>("POST", path, body, undefined, { context: { location } });
  check();
  if (channel?.type !== ChannelType.GROUP_DM || !channel.id) throw new Error(t("fEptJP"));
  surveyAction("group_dm_created");
  emit("CHANNEL_CREATE", channel);
  navigate(channelPath(null, channel.id));
  return channel.id;
}

async function createGroup(friends: readonly string[], invited: readonly string[], location: string, check: () => void) {
  return invited.length && friends.length === 1
    ? openGroup("/users/@me/channels/group-dm-shell", { recipient_id: friends[0] }, location, check)
    : openGroup("/users/@me/channels", { recipients: friends }, location, check);
}

export interface GroupDetails { name?: string; icon?: string | null }

export async function createGroupDM(ids: readonly string[], location: string, { name, icon }: GroupDetails = {}): Promise<void> {
  const check = owner();
  const { friends, invited } = splitRecipients(ids);
  const id = await createGroup(friends, invited, location, check);
  if (name || icon) await updateGroupDM(id, { ...(name && { name }), ...(icon && { icon }) });
  void inviteOthers(id, invited, check);
}

async function addRecipient(channelId: string, id: string, check: () => void) {
  const created = await api<Channel | null>("PUT", `/channels/${channelId}/recipients/${id}`, undefined, undefined, { context: { location: "Add Friends to DM" } })
    .catch((error: unknown) => { announce(t("8GEdej")); throw error; });
  check();
  announce(t("cU0t1F"));
  if (created?.id && created.id !== channelId) {
    surveyAction("group_dm_created");
    emit("CHANNEL_CREATE", created);
    navigate(channelPath(null, created.id));
    return created.id;
  }
  const user = getUser(id), channel = getChannel(channelId);
  if (!channel) throw new Error(t("fEptJP"));
  if (user && !recipientsOf(channel).includes(id)) emit("CHANNEL_RECIPIENT_ADD", { channel_id: channelId, user });
  return channelId;
}

export async function addToGroupDM(channel: Channel, ids: readonly string[], location: string): Promise<string> {
  const check = owner();
  let { friends, invited } = splitRecipients(ids);
  let id = channel.id;
  const [peer] = recipientsOf(channel);
  if (channel.type === ChannelType.DM && peer && (!isFriend(peer) || !friends.length)) {
    if (isFriend(peer)) friends = [...friends, peer];
    else invited = [...invited, peer];
    id = await createGroup(friends, invited, location, check);
  } else for (const friend of friends) id = await addRecipient(id, friend, check);
  void inviteOthers(id, invited, check);
  return id;
}
