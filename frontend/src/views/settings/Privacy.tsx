import { useContext, useEffect, useMemo, useState } from "react";
import { VisibleCategories } from "./search";
import { Anchor, Avatar, Button, Text, cx } from "@/components/common";
import { RelationshipType } from "@/discord/types";
import { t, tx } from "@/i18n";
import { DenyIcon, EyeSlashIcon, PaintPaletteIcon, UserPlatformIcon } from "@/icons";
import { getGuild, getRelationship, isIgnored, setting, useCurrentUser, useGuilds, useRelationshipStore, useUser, useUserSetting } from "@/stores";
import { orderedGuildIds, profileVisibility, type ProfileVisibility } from "@/stores/actions/activityPrivacy";
import { setNewNotifications } from "@/stores/actions/notificationSettings";
import { restrictedServers } from "@/stores/actions/privacy";
import { isStaffAccount } from "@/stores/accountSecurity";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { useExperimentBucket } from "@/stores/experiments";
import { useNewNotifications, useUserGuildSettingsStore } from "@/stores/userGuildSettings";
import { removeRelationship } from "@/stores/actions";
import { unignoreUser } from "@/stores/actions/people";
import { useSafetySetting } from "@/stores/actions/directSafety";
import { useNotificationSettingsStore, setNotificationSettings } from "@/stores/notifications";
import { setAlwaysMarkRead, useAlwaysMarkRead } from "@/stores/readState";
import { speechSupported } from "@/stores/speech";
import { userAvatarURL, userTag } from "@/utils";
import { openProfileActivitySync } from "./ActivitySync";
import { collapsedSubtitle } from "./collapsed";
import { ServerIcon } from "./ServerIcon";
import { ContentAgeNotice, ProfileAgeNotice } from "./AgeNotice";
import { profileVisibilityLocked } from "./agePolicy";
import { ProtoToggle, ProtoSelect } from "./controls";
import { Accordion, ButtonSetting, Category, Panel, ToggleSetting, RadioSetting, RelatedSettings, SelectSetting, SettingRow, SettingsSection, FieldSet, NavigatorSetting, StackedIcons } from "./ui";
import { useSettingsNavigation } from "./navigation";
import { setTrusted, setTrustedProtocol, trustedOrigins, trustedProtocols } from "@/markdown/links";
import { ConnectedGames } from "./ConnectedApps";
import { EmailNotificationsPage } from "./EmailNotifications";
import { SoundSettings } from "./SoundSettings";
import { DataUsage, helpLink, SponsoredContent } from "./DataUsage";
import { DirectMessages, FriendRequests, SpamFilter } from "./MessagingPermissions";
import { useSettingsRuntime } from "./runtime";
import { saveSetting, settingError, useProto } from "./prefs";
import { AppService } from "@/platform/native";
import { isAndroid } from "@/platform/phone";
import { NotificationAccess } from "./NotificationAccess";
import { SensitiveMediaFilters } from "./SensitiveMedia";
import { VerifiedDevices } from "./VerifiedDevices";
import "./privacy.css";
import { useFamilyCenter, showDowntimeSettings, familyIsManaged, initializeDowntimeSettings } from "@/stores/familyCenter";
import { refreshed } from "@/stores/copyRefresh";

export const serverEventExperiment = "2026-04-upcoming-server-event";
export const mentionColorExperiment = "2026-12-contextual-mention-badge-colors";
export const mentionBadgeTitle = "Show the number of mentions on the app icon";
export const alwaysReadTitle = "Always mark new messages as read";

function ProfileVisibilitySetting() {
  const status = useCurrentUser()?.age_verification_status;
  const teenDefaults = useDataRestrictions((state) => state.teenDefaults);
  const value = useUserSetting(profileVisibility);
  function change(next: ProfileVisibility) {
    const previous = profileVisibility();
    saveSetting(["privacy", "profileVisibility"], next);
    openProfileActivitySync(previous, next);
  }
  return <RadioSetting title={t("Qnf32C")} value={value} onChange={change} disabled={profileVisibilityLocked({ status, teenDefaults })} options={[
    { value: "PROFILE_VISIBILITY_FRIENDS_AND_ALL_GUILDS", label: t("Boxc8R"), description: t("nLj+nc") },
    { value: "PROFILE_VISIBILITY_FRIENDS_AND_SMALL_GUILDS", label: t("YOIKBt"), description: t("y0JZ4s") },
    { value: "PROFILE_VISIBILITY_FRIENDS_ONLY", label: t("u0nlJv"), description: t("4jnKHu") },
  ]} />;
}

function ActivityPrivacyLink() {
  const { navigate } = useSettingsNavigation();
  useGuilds();
  const restricted = useUserSetting(() => setting("privacy", "activityRestrictedGuildIds"));
  const sharing = useMemo(() => {
    const ids = new Set(restrictedServers("activity"));
    return orderedGuildIds().filter((id) => !ids.has(id));
  }, [restricted]);
  const guildName = sharing.length ? getGuild(sharing[0])?.name ?? "" : "";
  const subtitle = !sharing.length ? tx("QJIJ5p") : sharing.length === 1 ? tx("T+8J4A", { guildName }) : tx("3JyODQ", { guildName, count: sharing.length - 1 });
  const [front, back] = sharing;
  return <RelatedSettings>
    <NavigatorSetting icon={UserPlatformIcon} title={t(refreshed("Cq98yL", "rcMVXp"))} subtitle={subtitle} onClick={() => navigate("activity-privacy")}
      trailing={front && <StackedIcons front={{ node: <ServerIcon id={front} size={48} />, squircle: true }} back={back ? { node: <ServerIcon id={back} size={48} />, squircle: true } : undefined} />} />
  </RelatedSettings>;
}

export function PrivacyPage() {
  const user = useCurrentUser();
  return <Panel>
    <Category title={t("QDAriI")} id="data-usage">
      {user && <DataUsage key={user.id} user={user} />}
    </Category>
    <SponsoredContent />
    <Category title={t("ul884f")} subtitle={tx("N4jSgR", { $link: helpLink, learnMoreUrl: "38859942749463" })} id="profile-privacy">
      <ProfileAgeNotice />
      <ProfileVisibilitySetting />
      <ProtoToggle path={["notifications", "notifyFriendsOnProfileUpdate"]} title={t("F3llsQ")} subtitle={t("6goWcz")} />
      <ProtoToggle path={["privacy", "showLocalTime"]} title="Show my local time" />
      <ActivityPrivacyLink />
    </Category>
    <VerifiedDevices />
  </Panel>;
}

function RestrictedUser({ id, blocked, last }: { id: string; blocked: boolean; last: boolean }) {
  const relationship = getRelationship(id);
  const user = useUser(id) ?? relationship?.user;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function liftRestriction() {
    setPending(true);
    setError("");
    try {
      if (blocked) await removeRelationship(id, "User Settings");
      else await unignoreUser(id, "User Settings");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  if (!user) return null;
  const tag = userTag(user);
  return <div className={cx("settingsRestrictedUser", last && "last")}>
    <Avatar size={40} src={userAvatarURL(user, false, 80)} aria-hidden />
    <div>
      <Text variant="body-md/semibold" color="text-strong">{user.global_name ?? user.username}</Text>
      {user.global_name && <Text variant="body-sm/medium">{tag}</Text>}
      {error && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error}</Text>}
    </div>
    <Button variant="secondary" disabled={pending} submitting={pending}
      aria-label={t(blocked ? "izBDZN" : "e3qAIz", { name: tag })} onClick={liftRestriction}>{t(blocked ? "XyHpKH" : "8wXU9B")}</Button>
  </div>;
}

const restrictedPage = 5;

function RestrictedList({ ids, blocked }: { ids: string[]; blocked: boolean }) {
  const [limit, setLimit] = useState(restrictedPage);
  if (!ids.length) return null;
  const Icon = blocked ? DenyIcon : EyeSlashIcon;
  const title = t(blocked ? "PFOUKW" : "93ZDWE");
  return <SettingRow><section className="settingsRestrictedCard" aria-label={title}>
    <header>
      <span className="settingsRestrictedIcon"><Icon size="md" /></span>
      <div>
        <Text variant="body-md/semibold" color="interactive-text-active">{title}</Text>
        <Text variant="body-md/medium" color="text-default">{blocked ? t("r91W/h", { numberOfBlockedUsers: ids.length }) : t("rXUeOl", { numberOfIgnoredUsers: ids.length })}</Text>
      </div>
    </header>
    {ids.slice(0, limit).map((id, index) => <RestrictedUser key={id} id={id} blocked={blocked} last={index === ids.length - 1} />)}
    {limit < ids.length && <button type="button" className="settingsRestrictedMore wc-focus-ring" onClick={() => setLimit(limit + restrictedPage)}>
      <Text tag="span" variant="body-sm/semibold">{t("jULEDr", { numberOfUsers: Math.min(restrictedPage, ids.length - limit) })}</Text>
    </button>}
  </section></SettingRow>;
}

function RestrictedAccounts() {
  const { relationships, ignored } = useRelationshipStore();
  const ignoredIds = [...ignored].filter((id) => isIgnored(id));
  const blockedIds = [];
  for (const { id, type } of relationships.values()) if (type === RelationshipType.BLOCKED) blockedIds.push(id);
  if (!ignoredIds.length && !blockedIds.length) return null;
  return <Category title={t("+Iryf3")} id="ignore-block" subtitle={tx("0aNQo9", { $link: helpLink, helpArticle: "28084948873623" })}>
    <RestrictedList ids={blockedIds} blocked />
    <RestrictedList ids={ignoredIds} blocked={false} />
  </Category>;
}

function TrustedLinks({ account }: { account: string }) {
  const [origins, setOrigins] = useState(() => trustedOrigins(account));
  const [protocols, setProtocols] = useState(() => trustedProtocols(account));
  if (!origins.length && !protocols.length) return null;
  return <Category title="Trusted links" id="trusted-links">
    {origins.map((origin) => <ButtonSetting key={origin} title={origin} label={t("0lFmC9")} onClick={() => {
      setTrusted(account, origin, false);
      setOrigins(trustedOrigins(account));
    }} />)}
    {protocols.map((protocol) => <ButtonSetting key={protocol} title={protocol} label={t("0lFmC9")} onClick={() => {
      setTrustedProtocol(account, protocol, false);
      setProtocols(trustedProtocols(account));
    }} />)}
  </Category>;
}

export function MessagingPage() {
  const me = useCurrentUser();
  const showAlerts = useSafetySetting();
  const { navigate } = useSettingsNavigation();
  return <Panel>
    <Category title={t("3upKU8")} id="content-filters">
      <ContentAgeNotice key={`notice-${me?.id}`} />
      <SettingRow>
        <SettingsSection title={t("Hj/But")} description={tx("dliU4j", { $link: helpLink, learnMoreLink: "18210995019671" })}>
          <SensitiveMediaFilters key={me?.id} />
        </SettingsSection>
      </SettingRow>
      {showAlerts && <ProtoToggle path={["privacy", "inappropriateConversationWarnings"]} title={t("qFsx5q")} subtitle={tx("lunaRv", { $link: helpLink, learnMoreLink: "18210977897239" })} />}
      <ProtoToggle path={["textAndImages", "viewNsfwCommands"]} title={t("gvC6q7")} subtitle={t("zirUC1")} fallback={false} disabled={me?.nsfw_allowed !== true} />
      <ProtoToggle path={["textAndImages", "viewNsfwGuilds"]} title={t("L+yTsa")} subtitle={t("18HDKV")} fallback={false} disabled={me?.nsfw_allowed !== true} />
      <RelatedSettings>
        <NavigatorSetting icon={PaintPaletteIcon} title={t("iHH+ky")} subtitle={t("hOXd45")} onClick={() => navigate("appearance", "messages")} />
      </RelatedSettings>
    </Category>
    <Category title={t("Qwuoic")} id="spam-filters"><SpamFilter /></Category>
    <Category title={t("Y5GYcX")} id="direct-messages"><DirectMessages key={me?.id} /></Category>
    <FriendRequests />
    {me && <ConnectedGames key={`games-${me.id}`} />}
    <RestrictedAccounts />
    {me && <TrustedLinks key={me.id} account={me.id} />}
  </Panel>;
}

function UnreadExperiment() {
  const enabled = useUserGuildSettingsStore(useNewNotifications);
  const staff = isStaffAccount(useCurrentUser());
  if (!staff && !enabled) return null;
  return <ToggleSetting title={t("k6m/si")} subtitle={t("LGynPs")} value={enabled} onChange={(value) => setNewNotifications(value).catch(settingError)} />;
}

function NotificationOverview() {
  const local = useNotificationSettingsStore((s) => s.settings);
  const alwaysRead = useAlwaysMarkRead((s) => s.on);
  const showDowntime = useFamilyCenter(showDowntimeSettings);
  const serverEvents = useExperimentBucket(serverEventExperiment) > 0;
  const available = useSettingsRuntime((s) => s.boot?.desktopNotifications);
  const enabled = local.desktopType === "ALL";
  function toggle(on: boolean) {
    setNotificationSettings({ desktopType: on ? "ALL" : "NEVER" });
    if (on) AppService.allowNotifications().catch(settingError);
  }
  return <Category title={t("/dp6yY")} id="notifications-overview">
    {available && <NotificationAccess />}
    <ToggleSetting title={t("/0WCll")} subtitle={available ? t("wF9ih3") : "Desktop banners are unavailable in this session. You can still flash the app icon."}
      value={enabled} onChange={toggle} />
    <ToggleSetting title={t("xSmFQG")} subtitle={t("bd4j4x")} value={local.taskbarFlash} disabled={!enabled} onChange={(v) => setNotificationSettings({ taskbarFlash: v })} />
    <FieldSet title={t("FEVRDV")} compact>
      <ProtoToggle path={["notifications", "notifyFriendsOnGoLive"]} title={t("FSNIvs")} fallback={false} />
      <ProtoToggle path={["notifications", "enableFriendAnniversaryNotifications"]} title={t("NjOMvh")} />
      <ProtoToggle path={["notifications", "enableFriendOnlineNotifications"]} title={t("sQQgFj")} />
      {serverEvents && <ProtoToggle path={["notifications", "enableUpcomingServerEventNotifications"]} title={t("G8NPz6")} />}
      <ProtoToggle path={["notifications", "enableProfileUpdatesNotifications"]} title={t("xBLMhQ")} />
      <ProtoSelect path={["notifications", "reactionNotifications"]} title={t("Wxj9Hp")} fallback="NOTIFICATIONS_ENABLED" options={[{ value: "NOTIFICATIONS_ENABLED", label: t("9x/RtT") }, { value: "ONLY_DMS", label: t("fJAbQd") }, { value: "NOTIFICATIONS_DISABLED", label: t("xu+UDU") }]} />
    </FieldSet>
    <UnreadExperiment />
    <ToggleSetting title={alwaysReadTitle} subtitle="Marks messages in the open channel as read while you're scrolled to the bottom and can see the window, even when you're using another app. You still get notifications for them."
      value={alwaysRead} onChange={setAlwaysMarkRead} />
    {showDowntime && <>
      <ProtoToggle path={["notifications", "enableScreenDowntimeScheduleNotifications"]} title={t("onrAy7")} subtitle={t("/071J7")} fallback />
      <ToggleSetting title={t("z9h8Ym")} subtitle={t("TummoQ")} value={local.screenDowntimeReminder}
        onChange={(screenDowntimeReminder) => setNotificationSettings({ screenDowntimeReminder })} />
    </>}
  </Category>;
}

function MobileNotificationDelay() {
  const [seconds, setSeconds] = useProto(["voiceAndVideo", "afkTimeout"], 60);
  return <SelectSetting title={t("8rHeOr")} subtitle={t("eJE6+J")}
    value={String(seconds)} onChange={(value) => setSeconds(Number(value))}
    options={Array.from({ length: 10 }, (_, index) => {
      const minutes = index + 1;
      return { value: String(minutes * 60), label: t("iXLF9W", { minutes }) };
    })} />;
}

export function advancedNotificationTitles(speech: boolean) {
  const titles = [t("8rHeOr"), t("btbS+Z")];
  if (speech) titles.push(t("JZxxGx"));
  return titles;
}

function AdvancedNotifications() {
  const [expanded, setExpanded] = useState(false);
  const matching = useContext(VisibleCategories)?.some((category) => category.id === "notifications-advanced");
  const { navigate } = useSettingsNavigation();
  const policy = useNotificationSettingsStore((s) => s.settings.ttsType);
  const supported = speechSupported();
  const titles = advancedNotificationTitles(supported).map((title, index) => index ? title.toLocaleLowerCase() : title.charAt(0).toLocaleUpperCase() + title.slice(1).toLocaleLowerCase());
  const settings = <>
    <MobileNotificationDelay />
    <ProtoToggle path={["textAndImages", "enableTtsCommand"]} title={t("btbS+Z")}
      subtitle={tx("Q5crhR", { $link: (label, key) => <Anchor key={key} href="#audio-screen-reader" onClick={(event) => {
        event.preventDefault();
        navigate("accessibility", "audio-screen-reader");
      }}>{label}</Anchor> })} />
    {supported && <RadioSetting title={t("JZxxGx")} subtitle={t("HDLtJl")} value={policy}
      options={[{ value: "ALL_CHANNELS", label: t("B1AGeJ") }, { value: "SELECTED_CHANNEL", label: t("uzZg9e") }, { value: "NEVER", label: t("DYO5Oi") }]}
      onChange={(ttsType) => setNotificationSettings({ ttsType })} />}
  </>;
  return <Category title={t("31DySj")} id="notifications-advanced">
    {matching ? settings : <Accordion title={t(expanded ? "RyimDk" : "CUICbO")} subtitle={collapsedSubtitle(titles)} expanded={expanded} onToggle={setExpanded}>{settings}</Accordion>}
  </Category>;
}

export function NotificationsPage() {
  const local = useNotificationSettingsStore((s) => s.settings);
  const managed = useFamilyCenter(familyIsManaged);
  const session = useFamilyCenter((s) => s.epoch);
  const mentionColors = useExperimentBucket(mentionColorExperiment) > 0;
  useEffect(() => {
    if (managed) void initializeDowntimeSettings().catch(() => undefined);
  }, [managed, session]);
  return <Panel><NotificationOverview />
    <SoundSettings />
    <Category title={t("l6w3Vj")} id="badges">
      <ToggleSetting title={t("VH8AIJ")} subtitle={t("9K4qwX")} value={!local.disableUnreadBadge} onChange={(v) => setNotificationSettings({ disableUnreadBadge: !v })} />
      {!isAndroid && <ToggleSetting title={mentionBadgeTitle} subtitle="Shows how many mentions, direct messages and friend requests are waiting. Turn it off to see only the unread badge."
        value={!local.disableMentionBadge} onChange={(v) => setNotificationSettings({ disableMentionBadge: !v })} />}
      {mentionColors && <ProtoToggle path={["notifications", "contextualMentionBadgeColors"]} title={t("6qM+lz")} subtitle={t("B7YADZ")} fallback={false} />}
    </Category>
    <EmailNotificationsPage />
    <AdvancedNotifications />
  </Panel>;
}
