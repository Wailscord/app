import { useState, type ReactNode } from "react";
import { Avatar, Button, Heading, Modal, Text, TextButton } from "@/components/common";
import { t, tx } from "@/i18n";
import { CircleCheckIcon, DenyIcon, EyeSlashIcon, LockIcon } from "@/icons";
import { useMember } from "@/stores/member";
import { useRelationship, useRelationshipStore } from "@/stores/relationship";
import { useUser } from "@/stores/user";
import { useUserSetting } from "@/stores/userSettings";
import { RelationshipType } from "@/discord/types";
import { assetURL, displayAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { profileRestriction, rememberIgnoredProfiles, skipIgnored } from "./restriction";
import "./restrictedProfile.css";

export function PrivateProfileBar() {
  return <div className="privateProfileBar"><LockIcon size="xs" color="currentColor" /><Text tag="span" variant="body-sm/semibold">{t("KPnd2O")}</Text></div>;
}

export function PrivateProfileNotice({ name }: { name: string }) {
  return <div className="up-overlay up-card"><Text variant="body-sm/normal">{t("P8ij6Z", { username: name })}</Text></div>;
}

export function useProfileGate(userId: string) {
  const reason = useRelationshipStore(() => profileRestriction(userId));
  const skip = useUserSetting(skipIgnored);
  const [shown, setShown] = useState<string>();
  return { reason: shown === userId || reason === "ignored" && skip ? undefined : reason, show: () => setShown(userId) };
}

export function RestrictedCard({ userId, guildId, surface, show }: { userId: string; guildId?: string | null; surface: "popout" | "sidebar"; show(): void }) {
  const user = useUser(userId);
  const member = useMember(guildId, userId);
  const relationship = useRelationship(userId);
  if (!user) return null;
  const blocked = relationship?.type === RelationshipType.BLOCKED;
  const username = displayName(user, member, relationship);
  const Icon = blocked ? DenyIcon : EyeSlashIcon;
  return <section className={`up-outer user-profile-${surface}`} aria-label={user.username}><div className="up-inner"><div className="restrictedCard">
    <img src={assetURL(surface === "popout" ? "d720df17e0798bd9.svg" : "5682f76b7c3741bd.svg")} alt="" />
    <div className="restrictedCardBody">
      <div className="restrictedCardHead">
        <div className="profileLinkGateAvatar" aria-hidden><Avatar size={56} src={displayAvatarURL(user, member, guildId, false, 64)} /><span><Icon /></span></div>
        <Heading variant="heading-lg/semibold">{t("b33pLD")}</Heading>
      </div>
      <Text variant="body-sm/medium">{tx(blocked ? "8F+WNz" : "/cZp5s", { username })}</Text>
      <Button size="small" onClick={show}>{t("UJKH/l")}</Button>
      {!blocked && <TextButton textVariant="body-sm/medium" onClick={() => { rememberIgnoredProfiles(); show(); }}>{t("QbcRCJ")}</TextButton>}
    </div>
  </div></div></section>;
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
      {!blocked && <TextButton textVariant="body-sm/medium" onClick={() => { setShown(true); rememberIgnoredProfiles(); }}>{t("QbcRCJ")}</TextButton>}
    </div>
  </Modal>;
}
