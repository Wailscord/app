import type { User } from "@/discord/types";
import { t } from "@/i18n";
import type { Invite } from "@/stores/actions/guilds";
import { displayName } from "@/utils/names";
import "./markup.css";

export function inviteHeadline({ guild, channel, inviter, target_type, target_user, target_application }: Invite) {
  const username = inviter && displayName(inviter);
  if (!guild) return username ? t(channel?.name ? "5u47va" : "OsdY8B", { username }) : undefined;
  if (target_type === 2 && target_application) return username ? t("UW1Cav", { username }) : t("ENSuN3");
  if (target_type === 1 && target_user?.username) return t("x2L32Q", { username: displayName(target_user as User) });
  return username ? t("5u47va", { username }) : t("3rE1P8");
}

export function InviteCounts({ invite: { approximate_presence_count: online, approximate_member_count: total } }: { invite: Invite }) {
  return <div className="contentInviteCounts">
    {online != null && <span>{t("PIikks", { count: online })}</span>}
    {total != null && <span>{t("pAQJsJ", { count: total })}</span>}
  </div>;
}
