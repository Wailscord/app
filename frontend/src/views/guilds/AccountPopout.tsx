import { useRef, useState } from "react";
import { Button, ContextMenu, MenuItem, NewBadge, Scroller, CopyTooltip, Tooltip, cx, openContextMenu } from "@/components/common";
import type { CurrentUser, PresenceStatus } from "@/discord/types";
import { Part } from "@/extensions/Part";
import { t, tx } from "@/i18n";
import { CopyIcon, IdIcon, MoreHorizontalIcon, NitroWheelIcon, PencilIcon, ShopIcon, XSmallIcon } from "@/icons";
import { originalURL } from "@/platform/native";
import { navigate } from "@/router";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { isDeveloperMode, setting, useUserSetting } from "@/stores/userSettings";
import { userAvatarURL, userTag } from "@/utils";
import { AccountSwitchButton } from "@/views/accounts/Accounts";
import { CheckpointEntry } from "@/views/checkpoint/Entry";
import { AccountClips } from "@/views/clips/AccountClips";
import { copyText } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { AccountActivity, AccountWidgets } from "@/views/profile/AccountPreviews";
import { AccountBadges, openBadgeDirectory } from "@/views/profile/badges/AccountBadges";
import { TenureLevelUp } from "@/views/profile/badges/TenureLevelUp";
import { GameStatsCoachmark } from "@/views/profile/GameStatsCoachmark";
import { ProfileBio } from "@/views/profile/ProfileBody";
import { ProfileHeader, ProfileName } from "@/views/profile/ProfileHeader";
import { useProfileLayers } from "@/views/profile/ProfileLayers";
import type { ProfileTarget } from "@/views/profile/ProfileUpdates";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { useProfileData } from "@/views/profile/useProfileData";
import { openSettings } from "@/views/settings/store";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { AccountOrbs } from "./AccountOrbs";
import type { StatusPrompt } from "@/stores/customStatus";
import { AccountBubble, AccountStatus, showStatusError } from "./AccountStatus";
import "../profile/profile.css";
import "./accountPopout.css";

interface Props {
  user: CurrentUser;
  status: PresenceStatus;
  levelUp?: boolean;
  onClose(): void;
  onCustomStatus(prompt?: StatusPrompt): void;
}

function ProfileNotice({ user, close }: { user: CurrentUser; close(): void }) {
  const visibility = useUserSetting(() => setting("privacy", "profileVisibility"));
  const label = visibility === "PROFILE_VISIBILITY_FRIENDS_ONLY" ? "0UBDvq" : visibility === "PROFILE_VISIBILITY_FRIENDS_AND_SMALL_GUILDS" ? "9AvQO/" : "dqQ7AN";
  const privateNotice = useDiscoveryContent(DiscoveryContent.PRIVATE_PROFILE_INLINE_NOTICE, user.nsfw_allowed === false);
  const dismissed = useDiscoveryContentDismissed(DiscoveryContent.USER_PROFILE_PREMIUM_AND_SHOP_ENTRY_POINTS);
  const dismissOnNavigation = useExperimentBucket("2026-12-amp-up-your-profile-negative-test") === 1;
  const premium = user.premium_type === 2;
  const id = privateNotice ? DiscoveryContent.PRIVATE_PROFILE_INLINE_NOTICE : DiscoveryContent.USER_PROFILE_PREMIUM_AND_SHOP_ENTRY_POINTS;
  function dismiss() { void dismissDiscoveryContent(id).catch(showStatusError); }
  function leave() { if (dismissOnNavigation) dismiss(); close(); }
  const hide = <button type="button" className="acp-dismiss wc-focus-ring" aria-label={t("WAI6xu")} onClick={dismiss}><XSmallIcon size="xs" /></button>;
  if (privateNotice) return <aside className="acp-notice up-overlay"><div>{tx(label, {
    privacySettingsLink: (children, key) => <button key={key} type="button" onClick={() => { close(); openSettings("data-privacy"); }}>{children}</button>,
  })}</div>{hide}</aside>;
  if (dismissed) return null;
  return <aside className={cx("acp-promo up-overlay", !premium && "acp-upsell")}>
    <div><strong>{t("EIYbj6")}</strong>{hide}</div>
    <div><Button size="small" variant="secondary" icon={NitroWheelIcon} onClick={() => {
      leave(); if (premium) navigate("/store"); else openNitroPurchase();
    }}>{t(premium ? "0Q61kF" : "x6rkDp")}</Button>
    <Button size="small" variant="secondary" icon={ShopIcon} onClick={() => { leave(); navigate("/shop"); }}>{t("b2d0N0")}</Button></div>
  </aside>;
}

function CopyName({ name }: { name: string }) {
  return <CopyTooltip text={t("y5MwJy")} value={name} delay={0} labelChild={false}>
    {(copyName) => <button type="button" className="acp-copyName wc-focus-ring" aria-label={t("y5MwJy")} onClick={() => {
      if (!hidePersonalInformation(useStreamerMode.getState())) copyName();
    }}><CopyIcon size="xs" /></button>}
  </CopyTooltip>;
}

export function AccountPopout({ user, status, levelUp, onClose, onCustomStatus }: Props) {
  const [levelling, setLevelling] = useState(levelUp);
  const edit = useRef<HTMLButtonElement>(null);
  const data = useProfileData(user.id, null);
  const { theme } = data;
  const { style, layers } = useProfileLayers(data.profile, "popout", theme.style);
  const bucket = useExperimentBucket("2026-12-account-popout-cleanup");
  const compact = bucket === 1 || bucket === 2;
  const connected = useLurkingStore(s => s.connected && !!s.sessionId);
  const hidden = useStreamerMode(hidePersonalInformation);
  const developer = useUserSetting(isDeveloperMode) && !hidden;
  const fresh = useDiscoveryContent(DiscoveryContent.DISPLAY_NAME_STYLES_FLYWHEEL_EDIT_PROFILE_NEW_BADGE, !hidden && connected);
  if (!data.isSelf || !data.user) return null;
  const profile = connected && !data.failed && !data.loading && data.profile?.user.id === user.id ? data.profile : undefined;
  function open(tab?: "widgets" | "wishlist" | "servers" | "friends" | "activity", target?: ProfileTarget) {
    if (hidePersonalInformation(useStreamerMode.getState())) return;
    onClose(); openUserProfileModal(user.id, undefined, tab, target);
  }
  function editProfile() {
    if (fresh) void dismissDiscoveryContent(DiscoveryContent.DISPLAY_NAME_STYLES_FLYWHEEL_EDIT_PROFILE_NEW_BADGE).catch(showStatusError);
    onClose(); openSettings("profiles");
  }
  function copy(value: string) {
    if (!isDeveloperMode() || hidePersonalInformation(useStreamerMode.getState())) return;
    copyText(originalURL(value)); onClose();
  }
  const overflow = compact && !hidden && <Tooltip text={t("UKOtz+")}><button type="button" className="up-bannerButton wc-focus-ring"
    aria-label={t("UKOtz+")} aria-haspopup="menu" onClick={event => openContextMenu(event, close => <ContextMenu onClose={close} aria-label={t("UKOtz+")}>
      <MenuItem id="view" label={t("+Xp3hq")} action={() => open()} />
      {developer && <MenuItem id="copy-info" label={t("QvQeLv")}>
        <MenuItem id="id" label={t("/AXYnE")} action={() => copy(user.id)} />
        <MenuItem id="link" label={t("E+rSVy")} action={() => copy(`https://discord.com/users/${user.id}`)} />
        {user.avatar && <MenuItem id="avatar" label={t("gERDvM")} action={() => copy(userAvatarURL(user, true, 1024))} />}
        {data.banner && <MenuItem id="banner" label={t("hsNv0R")} action={() => { if (data.banner) copy(data.banner); }} />}
      </MenuItem>}
    </ContextMenu>)}><MoreHorizontalIcon size="xs" /></button></Tooltip>;
  const presence = <AccountStatus status={status} />;
  const badges = !hidden && connected && <AccountBadges onClose={onClose} hasVisibleBadges={data.badges.length > 0} />;
  const clips = !hidden && <AccountClips onClose={onClose} />;
  const orbs = !hidden && <Part name="account.orbs"><AccountOrbs close={onClose} /></Part>;
  return <section className={cx("up-outer up-themeContainer user-profile-popout account-popout", theme.className)} style={style} aria-label={t("5fWB8U")}>
    <div className="up-inner">
      <ProfileHeader data={data} onClose={onClose} privateIdentity={hidden} onOpenProfile={() => open()} actions={overflow}
        statusBubble={hidden ? null : <AccountBubble edit={(prompt) => { onClose(); onCustomStatus(prompt); }} />} />
      <Scroller className="up-body" fade>
        {hidden ? <strong className="up-displayName">{user.global_name ?? t("5fWB8U")}</strong> : <>
          <ProfileName data={data} onOpen={() => open()} onBadges={connected ? () => { onClose(); openBadgeDirectory(); } : undefined}
            trailing={<CopyName name={userTag(user)} />} />
          {profile && <ProfileNotice user={user} close={onClose} />}
          {!compact && <ProfileBio data={data} compact onOpen={() => open()} />}
          {!compact && profile && <AccountWidgets data={data} open={open} />}
          {bucket !== 2 && connected && status !== "invisible" && status !== "offline" && !profile?.private &&
            <AccountActivity id={user.id} open={open} expand={() => open("activity")} close={onClose} />}
          {data.failed && <span className="acp-error" role="status">{t("L9wE7H")}</span>}
        </>}
        {compact && <div className="acp-edit"><Button ref={edit} size="small" fullWidth icon={PencilIcon}
          aria-label={fresh ? `${t("s5vZlQ")}, ${t("y2b7CA")}` : undefined} onClick={editProfile}>{t("s5vZlQ")}</Button>
          {fresh && <span className="up-updateDot" aria-hidden />}</div>}
        <CheckpointEntry account close={onClose} />
        <ul className="up-overlay acp-menu">
          {!compact && <li className="acp-item"><div className="acp-row">
            <button type="button" ref={edit} className="acp-action wc-focus-ring" onClick={editProfile}>
              <span className="acp-icon"><PencilIcon size="xs" /></span><span className="acp-label">{t("s5vZlQ")}</span>{fresh && <NewBadge />}
            </button></div></li>}
          {!compact && presence}{badges}{compact ? orbs : clips}{compact ? clips : orbs}
        </ul>
        <ul className="up-overlay acp-menu">
          {compact && presence}<AccountSwitchButton onClose={onClose} />
          {developer && <li className="acp-item"><div className="acp-row">
            <button type="button" className="acp-action wc-focus-ring" onClick={() => copy(user.id)}>
              <span className="acp-icon"><IdIcon size="xs" /></span><span className="acp-label">{t("/AXYnE")}</span>
            </button></div></li>}
        </ul>
        {!hidden && <GameStatsCoachmark profile={profile} target={edit} close={onClose} />}
      </Scroller>
    </div>
    {layers}
    {levelling && <TenureLevelUp onClose={() => setLevelling(false)} />}
  </section>;
}
