import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar, Button, Text, TextButton, cx } from "@/components/common";
import { DenyIcon, EyeSlashIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { useMember } from "@/stores/member";
import { useRelationship, useRelationshipStore } from "@/stores/relationship";
import { useUser } from "@/stores/user";
import { useUserSetting } from "@/stores/userSettings";
import { displayAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { ProfileMutuals } from "./ProfileBody";
import { ProfileHeader, ProfileName } from "./ProfileHeader";
import { useProfileLayers } from "./ProfileLayers";
import { profileRestriction, rememberIgnoredProfiles, skipIgnored, type ProfileRestriction } from "./restriction";
import { watchProfileLink } from "./profileStore";
import { useProfileData } from "./useProfileData";
import { openUserProfileModal } from "./UserProfileModal";
import "./profile.css";

interface Props { userId: string; guildId?: string; current(): boolean }

function Preview({ userId, guildId, current, focus }: Props & { focus: boolean }) {
  const data = useProfileData(userId, guildId, "cached");
  const { layers, style } = useProfileLayers(data.profile, "embed", data.theme.style, current);
  const heading = useRef<HTMLElement>(null);
  const missing = data.profile == null;
  useEffect(() => watchProfileLink(userId, guildId, current), [userId, guildId, current, missing]);
  useEffect(() => { if (focus) heading.current?.focus(); }, [focus]);
  if (!data.user) return null;
  const { theme } = data;
  function open(tab?: "friends" | "servers") {
    if (current()) openUserProfileModal(userId, guildId, tab);
  }
  return <article ref={heading} tabIndex={-1} aria-label={t("8yRya1", { name: data.name })}
    className={cx("up-outer up-themeContainer profileLinkCard user-profile-embed", theme.className)} style={style}>
    <div className="up-inner">
      {data.profile?.private && <div className="profileLinkPrivate" />}
      <ProfileHeader data={data} guildId={guildId} preview onOpenProfile={() => open()} />
      {data.failed && <Text variant="body-sm/normal" color="text-feedback-warning" role="status">{t("L9wE7H")}</Text>}
      <ProfileName data={data} onOpen={() => open()} />
      {!data.isSelf && !data.user.system && <ProfileMutuals data={data} onFriends={() => open("friends")} onServers={() => open("servers")} />}
      {data.profile?.private && <Text className="profileLinkInfo" variant="body-sm/normal" color="text-subtle">
        {t("P8ij6Z", { username: data.name })}
      </Text>}
      <footer><Button fullWidth size="small" onClick={() => open()}>{t("iXAna6")}</Button></footer>
    </div>
    {layers}
  </article>;
}

function Gate({ userId, guildId, current, reason }: Props & { reason: ProfileRestriction }) {
  const [revealed, setRevealed] = useState(false);
  const skip = useUserSetting(skipIgnored);
  const user = useUser(userId);
  const member = useMember(guildId, userId);
  const relationship = useRelationship(userId);
  const allowed = useCallback(() => current() && reason === profileRestriction(userId) &&
    (!reason || revealed || reason === "ignored" && skipIgnored()), [current, userId, reason, revealed]);
  if (!reason || revealed || reason === "ignored" && skip) {
    return <Preview userId={userId} guildId={guildId} current={allowed} focus={revealed} />;
  }
  if (!user) return null;
  const username = displayName(user, member, relationship);
  function reveal(remember: boolean) {
    if (!current() || reason !== profileRestriction(userId)) return;
    setRevealed(true);
    if (remember && reason === "ignored") rememberIgnoredProfiles();
  }
  return <article className="up-outer profileLinkCard profileLinkGate" aria-label={t("8yRya1", { name: username })}>
    <div className="profileLinkGateAvatar" aria-hidden>
      <Avatar size={56} src={displayAvatarURL(user, member, guildId, false, 64)} aria-label={user.username} />
      <span>{reason === "blocked" ? <DenyIcon /> : <EyeSlashIcon />}</span>
    </div>
    <Text variant="heading-lg/semibold" color="text-strong">{t("b33pLD")}</Text>
    <Text variant="body-sm/medium" color="text-default">{tx(reason === "blocked" ? "8F+WNz" : "/cZp5s", { username })}</Text>
    <Button size="small" onClick={() => reveal(false)}>{t("UJKH/l")}</Button>
    {reason === "ignored" && <TextButton textVariant="body-sm/medium" onClick={() => reveal(true)}>{t("QbcRCJ")}</TextButton>}
  </article>;
}

export function ProfileEmbed(props: Props) {
  const reason = useRelationshipStore(() => profileRestriction(props.userId));
  return <Gate key={reason} {...props} reason={reason} />;
}
