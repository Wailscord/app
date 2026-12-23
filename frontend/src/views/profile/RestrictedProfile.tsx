import { useState, type ReactNode } from "react";
import { Avatar, Button, Heading, Modal, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { CircleCheckIcon, DenyIcon, EyeSlashIcon, LockIcon } from "@/icons";
import { useMember } from "@/stores/member";
import { useRelationship, useRelationshipStore } from "@/stores/relationship";
import { useUser } from "@/stores/user";
import { useUserSetting } from "@/stores/userSettings";
import { displayAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { profileRestriction, rememberIgnoredProfiles, skipIgnored } from "./restriction";
import "./restrictedProfile.css";

export function PrivateProfileBar() {
  return <div className="privateProfileBar"><LockIcon size="xs" color="currentColor" /><Text tag="span" variant="body-sm/semibold">{t("KPnd2O")}</Text></div>;
}

export function RestrictedProfile({ userId, guildId, onClose, children }: { userId: string; guildId?: string; onClose(): void; children: ReactNode }) {
  const reason = useRelationshipStore(() => profileRestriction(userId));
  const skip = useUserSetting(skipIgnored);
  const [shown, setShown] = useState(!reason);
  const user = useUser(userId);
  const member = useMember(guildId, userId);
  const relationship = useRelationship(userId);
  if (!user || shown || !reason || reason === "ignored" && skip) return children;
  const username = displayName(user, member, relationship);
  const blocked = reason === "blocked";
  const Icon = blocked ? DenyIcon : EyeSlashIcon;
  return <Modal size="small" aria-label={t("KRe1Fk", { name: username })} onClose={onClose}>
    <div className="restrictedProfile">
      <div className="profileLinkGateAvatar" aria-hidden><Avatar size={80} src={displayAvatarURL(user, member, guildId, false, 160)} /><span><Icon /></span></div>
      <Heading variant="heading-xl/semibold" color="text-default">{t("b33pLD")}</Heading>
      <Text variant="body-md/medium">{tx(blocked ? "T7QiLn" : "MnEowy", { username })}</Text>
      <ul className="restrictedProfileFacts">
        {["kcuWva", blocked ? "QxrDY1" : "W6fjkS"].map((key) => <li key={key}><CircleCheckIcon size="md" /><Text>{t(key as "kcuWva")}</Text></li>)}
      </ul>
      <Button onClick={() => setShown(true)}>{t("UJKH/l")}</Button>
      {!blocked && <Button variant="link" size="small" onClick={() => { setShown(true); rememberIgnoredProfiles(); }}>{t("QbcRCJ")}</Button>}
    </div>
  </Modal>;
}
