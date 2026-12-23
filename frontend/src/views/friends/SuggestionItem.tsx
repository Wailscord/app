import { Avatar, Text } from "@/components/common";
import { t } from "@/i18n";
import { CheckmarkLargeIcon, XSmallIcon } from "@/icons";
import type { FriendSuggestion } from "@/platform/native";
import { addFriend, ignoreSuggestion } from "@/stores/actions";
import { getStatus } from "@/stores/presence";
import { displayName, userAvatarURL } from "@/utils";
import { openUserProfileModal } from "@/views/profile";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { ActionButton, run } from "./RowActions";

export function SuggestionItem({ suggestion }: { suggestion: FriendSuggestion }) {
  const { suggested_user: user, reasons } = suggestion;
  const name = displayName(user);
  const status = getStatus(user.id);
  const steam = reasons?.find((reason) => reason.platform_type === "steam")?.name.trim();
  const detail = steam ? t("EXo4Wz", { name: steam }) : reasons?.[0]?.name;
  const label = t("9dglzB", { name });
  return <><div className="fp-peopleListItem" role="listitem">
    <button className="fp-rowButton" aria-label={steam ? `${label}, ${detail}` : label} onClick={() => openUserProfileModal(user.id)} />
    <div className="fp-rowContent"><div className="fp-listItemContents">
      <div className="fp-userInfo"><Avatar className="fp-avatar" src={userAvatarURL(user, false, 64)} size={32} status={status === "offline" ? undefined : presenceToAvatarStatus(status)} />
        <div className="fp-text"><div className="fp-discordTag"><Text variant="body-md/semibold" color="text-strong" className="fp-username">{name}</Text><Text variant="body-sm/normal" className="fp-accountIdentifier">{user.username}</Text></div>
          {detail && <Text variant="body-sm/normal" color="text-muted" lineClamp={1}>{detail}</Text>}</div>
      </div>
      <div className="fp-actions">
        <ActionButton label={t("Zcibdf")} spoken="u4RMWj" name={name} kind="accept" onClick={() => run(addFriend(user.id, "Friends", undefined, true))}><CheckmarkLargeIcon size="refresh_sm" color="currentColor" /></ActionButton>
        <ActionButton label={t("xuio0C")} spoken="u4RMWj" name={name} kind="deny" onClick={() => run(ignoreSuggestion(user.id))}><XSmallIcon size="refresh_sm" color="currentColor" /></ActionButton>
      </div>
    </div></div>
  </div><div className="fp-divider" /></>;
}
