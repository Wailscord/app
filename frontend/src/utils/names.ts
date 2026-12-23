import { ChannelType, type Channel, type Member, type Relationship, type User } from "@/discord/types";
import { t } from "@/i18n";
import { getCurrentUser } from "@/stores/user";

export function userName(user: Pick<User, "username" | "global_name"> | null | undefined): string {
  if (user == null) return "";
  return user.global_name != null && user.global_name !== "" ? user.global_name : user.username;
}

export function userTag(user: Pick<User, "username" | "discriminator">): string {
  return user.discriminator != null && user.discriminator !== "0" ? `${user.username}#${user.discriminator}` : user.username;
}

export function displayName(
  user: Pick<User, "username" | "global_name"> | null | undefined,
  member?: Pick<Member, "nick"> | null,
  relationship?: Pick<Relationship, "nickname"> | null,
): string {
  if (member?.nick != null && member.nick !== "") return member.nick;
  if (relationship?.nickname != null && relationship.nickname !== "") return relationship.nickname;
  return userName(user);
}

export function privateChannelName(channel: Channel, recipients: User[], nickname?: (id: string) => string | null): string {
  if (channel.name != null && channel.name !== "") return channel.name;
  if (!recipients.length && channel.type === ChannelType.GROUP_DM) return t("9Uk8PF", { name: userName(getCurrentUser()) });
  return recipients.map((u) => nickname?.(u.id) ?? userName(u)).join(", ");
}

export function groupInviteName(channel: Channel, recipients: User[], nickname?: (id: string) => string | null): string {
  if (channel.name) return channel.name;
  const names = recipients.map((user) => nickname?.(user.id) ?? userName(user));
  const [first, second, third] = names;
  switch (names.length) {
    case 0: return "";
    case 1: return t("J+Wpst", { first });
    case 2: return t("gwRP0Y", { first, second });
    case 3: return t("QDB5et", { first, second, third });
    default: return t("VYfueb", { first, second, third, count: names.length - 3 });
  }
}
