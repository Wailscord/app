import { useState, type CSSProperties, type ReactNode } from "react";
import { Avatar, Clickable, Tag, Text, Tooltip, openContextMenu, type MenuEntry } from "@/components/common";
import { ModerationIcon, MoreHorizontalIcon, ShopSparkleIcon } from "@/icons";
import { ProfileLookMenu, useProfileLook } from "./ProfileLook";
import { useAccess } from "@/stores/channelAccess";
import { canSearchMembers } from "@/stores/memberSafety";
import { copyText } from "@/views/menus/shared";
import { openModView } from "@/views/guilds/modView/state";
import { t } from "@/i18n";
import { RelationshipType, type User } from "@/discord/types";
import { useActivities, useMemberColor, useOnlineDevice } from "@/stores";
import { useLocalPrefs } from "@/views/settings/prefs";
import { UserServerTag } from "@/views/guilds/ServerTag";
import { roleGradientCSS, userTag } from "@/utils";
import { FriendButton } from "./Friendship";
import { NameTheme, StyledName } from "./StyledName";
import { customStatusOf, isStreaming } from "@/views/members/activity";
import { ProfileBadges } from "./badges/ProfileBadges";
import { StatusBubble } from "./StatusBubble";
import { StatusWithReplies } from "./StatusReply";
import { presenceToAvatarStatus, type ProfileData } from "./useProfileData";
import { openUserProfileModal } from "./UserProfileModal";
import { MediaViewer } from "@/views/chat/accessories/media";
import { shareProfileEntry } from "./ShareProfile";
import { safetyEntries } from "./UserContextMenu";
import { originalURL } from "@/platform/native";
import { useExperimentBucket } from "@/stores/experiments";
import { openReportBot, openReportUser } from "./ReportBot";
import { profileMedia, type GalleryMedia } from "@/views/chat/accessories/gallery";

export function copyInfo(user: User, avatar?: string, banner?: string): MenuEntry {
  const copy = (id: string, label: string, value: string): MenuEntry => ({ type: "item", id, label, action: () => copyText(value) });
  const items = [copy("copy-id", t("/AXYnE"), user.id), copy("copy-link", t("E+rSVy"), `https://discord.com/users/${user.id}`)];
  if (avatar) items.push(copy("copy-avatar", t("gERDvM"), originalURL(avatar)));
  if (banner) items.push(copy("copy-banner", t("hsNv0R"), originalURL(banner)));
  return { type: "item", id: "copy-info", label: t("QvQeLv"), children: items };
}

export function ProfileHeader({ data, guildId, onClose, modal = false, onOpenProfile, statusBubble, actions, privateIdentity, switchProfile }: {
  data: ProfileData; guildId?: string | null; onClose?: () => void; modal?: boolean; onOpenProfile?: () => void;
  statusBubble?: ReactNode; actions?: ReactNode; privateIdentity?: boolean; switchProfile?: MenuEntry;
}) {
  const activities = useActivities(data.user?.id ?? "");
  const device = useOnlineDevice(data.user?.id ?? "");
  const look = useProfileLook(data, modal);
  const modView = useAccess(() => !data.isSelf && !!guildId && canSearchMembers(guildId));
  const [viewing, setViewing] = useState<GalleryMedia | null>(null);
  const custom = data.ignored || data.relationship?.type === 2 ? null : customStatusOf(activities);
  const canReport = useExperimentBucket("2023-09_iar_user_reporting") === 1;
  const user = data.user;
  if (user == null) return null;
  const avatarSize = modal ? 120 : 80;
  const onOpen = () => {
    if (modal) {
      if (data.avatar) setViewing(profileMedia(data.avatar, t("lqaIxI"), user.username));
    } else {
      if (onOpenProfile) return onOpenProfile();
      onClose?.();
      openUserProfileModal(user.id, guildId ?? undefined);
    }
  };
  const mask = modal ? "radial-gradient(circle 68px at 84px 140px, transparent 67px, #000 68px)" : "radial-gradient(circle 46px at 56px 101px, transparent 45px, #000 46px)";
  const banner = data.banner;
  const bannerStyle = { backgroundColor: data.accent, backgroundImage: banner ? `url("${banner}")` : undefined, maskImage: mask };
  const app = user.bot ? data.profile?.application : undefined;
  const reports: MenuEntry[] = [];
  if (app) reports.push({ type: "item", id: "report-app", label: t("NgA5vp"), color: "danger", action: () => openReportBot({ user, app: { ...app, name: app.name ?? user.username }, guildId: guildId ?? undefined }) });
  else if (canReport && !data.isSelf && !user.bot && !user.system) reports.push({ type: "item", id: "report-user", label: t("A1MM3D"), color: "danger", action: () => openReportUser(user.id, guildId ?? undefined) });
  const more = (event: React.MouseEvent) => openContextMenu(event, (close) => <ProfileLookMenu look={look} close={close}
    switchProfile={switchProfile} before={{ type: "item", id: "view-profile", label: t(modal ? "xB7MI3" : "+Xp3hq"), action: onOpen }}
    after={{ type: "group", items: [shareProfileEntry(user), ...data.isSelf ? [] : safetyEntries(user, data.relationship?.type ?? 0, data.ignored), ...reports, copyInfo(user, data.avatar, data.banner)] }} />);
  return <header className="up-header">
    {modal && banner ? <Clickable className="up-banner" style={{ ...bannerStyle, cursor: "zoom-in" }} aria-label={t("Vgdusv")} onClick={() => setViewing(profileMedia(banner, t("BSVog8"), user.username))} />
      : <div className="up-banner" style={bannerStyle} />}
    {actions && <div className="up-headerButtons">{actions}</div>}
    {(!onOpenProfile || !data.isSelf) && <div className="up-headerButtons">
      {modView && guildId && <Tooltip text={t("kj3tz2")}><button className="up-bannerButton" aria-label={t("kj3tz2")}
        onClick={() => { onClose?.(); openModView(guildId, user.id); }}><ModerationIcon size="xs" /></button></Tooltip>}
      {!modal && !data.isSelf && data.relationship?.type !== RelationshipType.BLOCKED && !user.bot && !user.system && <FriendButton user={user} className="up-bannerButton" />}
      {look.button && <Tooltip text={t("xNdRDO")}><button type="button" className="up-bannerButton" aria-label={t("xNdRDO")} aria-haspopup="menu"
        onClick={(event) => openContextMenu(event, (close) => <ProfileLookMenu look={look} close={close} />)}><ShopSparkleIcon size="xs" color="currentColor" /></button></Tooltip>}
      <Tooltip text={t("UKOtz+")}><button type="button" className="up-bannerButton" aria-label={t("UKOtz+")} aria-haspopup="menu" onClick={more}><MoreHorizontalIcon size="xs" color="currentColor" /></button></Tooltip>
    </div>}
    <Clickable className="up-avatar" style={{ cursor: modal ? "zoom-in" : "pointer" }} onClick={onOpen} aria-label={t(modal ? "xB7MI3" : "+Xp3hq")}>
      <Avatar src={data.avatar} size={avatarSize} status={user.bot === true ? undefined : presenceToAvatarStatus(data.status, isStreaming(activities))} device={device} decoration={data.decoration} aria-label={privateIdentity ? t("5fWB8U") : user.username} />
    </Clickable>
    {viewing && <MediaViewer item={viewing} onClose={() => setViewing(null)} />}
    {statusBubble !== undefined ? statusBubble : custom && !data.isSelf ? <StatusWithReplies user={user} name={data.name} emoji={custom.emoji} text={custom.state} /> :
      custom && <StatusBubble label={t("SlKMnR")} emoji={custom.emoji} text={custom.state} />}
  </header>;
}

export function ProfileName({ data, onOpen, large = false, trailing, onBadges }: {
  data: ProfileData; onOpen?: () => void; large?: boolean; trailing?: ReactNode; onBadges?: () => void;
}) {
  const user = data.user;
  const guildId = data.guildId ?? data.member?.guild_id;
  const color = useMemberColor(guildId, user?.id ?? "");
  const roleStyle = useLocalPrefs((s) => s.roleStyle);
  const desaturate = useLocalPrefs((s) => s.desaturateUserColors);
  if (user == null) return null;
  const style: CSSProperties = {};
  if (color != null) {
    style.color = roleStyle !== "username" ? undefined : color.colors != null ? "transparent" : color.color;
    style.backgroundImage = roleStyle === "username" && color.colors != null ? roleGradientCSS(color.colors) : undefined;
    style.backgroundClip = style.backgroundImage != null ? "text" : undefined;
  }
  if (desaturate && color) style.filter = "saturate(0)";
  const name = <Text variant={large ? "heading-xl/semibold" : "heading-lg/semibold"} color="text-strong" className="up-displayName" style={style}>
    {roleStyle === "dot" && color != null && <span className="up-roleColorDot" style={{ background: color.colors != null ? roleGradientCSS(color.colors) : color.color }} />}
    <NameTheme value={data.theme.theme}>
      <StyledName name={data.name} styles={data.member?.display_name_styles ?? user.display_name_styles} effects={guildId == null} animated />
    </NameTheme>
    {user.bot === true && <> <Tag type="BOT" verified={((user.public_flags ?? 0) & 65536) !== 0} /></>}
  </Text>;
  return <div className="up-nameSection">
    <div className="up-displayNameRow">{onOpen != null ? <Clickable onClick={onOpen} className="up-nameClickable">{name}</Clickable> : name}{trailing}</div>
    <div className="up-usernameAndPronounsRow">
      <Text variant="body-sm/normal" color="text-strong" tag="span">{userTag(user)}</Text>
      <UserServerTag user={user} member={data.member} />
      {data.pronouns !== "" && <><div className="up-dotSpacer" /><Tooltip text={t("GI2A8C")}><Text tag="span" variant="body-sm/normal" color="text-strong" className="up-pronouns" aria-label={t("DRI+T7", { pronouns: data.pronouns })}>{data.pronouns}</Text></Tooltip></>}
    </div>
    <ProfileBadges data={data} onBadges={onBadges} />
  </div>;
}
