import { Avatar, Text } from "@/components/common";
import type { User } from "@/discord/types";
import { t } from "@/i18n";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import { api } from "@/stores/actions/messages";
import { userAvatarURL } from "@/utils";
import "./nitroAffinity.css";

export function loadNitroFriends(signal: AbortSignal) {
  return api<User[]>("GET", "/users/@me/billing/nitro-affinity", undefined, undefined, undefined, signal);
}

export function NitroAffinity() {
  const { data: friends = [] } = useShopRequest(loadNitroFriends);
  if (friends.length < 2) return null;
  return <div className="nitroAffinity">
    <div>{friends.map((friend) => <Avatar key={friend.id} size={20} src={userAvatarURL(friend, false, 40)} aria-hidden />)}</div>
    <Text variant="body-sm/medium">{t("HaVk0X", { username: friends[0].global_name ?? friends[0].username, numFriends: friends.length - 1 })}</Text>
  </div>;
}
