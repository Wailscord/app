import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Modal, Scroller, Spinner, TabBar, Text, cx, useEscapeLayer, type MenuEntry, type TabBarItem } from "@/components/common";
import { announce } from "@/components/common/announce";
import type { CurrentUser, User } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { ArrowSmallLeftIcon } from "@/icons";
import { navigateToGuild } from "@/router";
import { isPhone } from "@/platform/phone";
import { useActivities, useCurrentUser } from "@/stores";
import { getMember } from "@/stores/member";
import { displayName } from "@/utils/names";
import { PrivateProfileBar, RestrictedProfile } from "./RestrictedProfile";
import { useDataConsents } from "@/stores/actions/consent";
import { Slot } from "@/extensions/Slot";
import { ProfileHeader, ProfileName } from "./ProfileHeader";
import { useProfileLayers } from "./ProfileLayers";
import { MemberSince, MutualList, ProfileBio, ProfileBody, ProfileNote, ProfileRoles } from "./ProfileBody";
import { BotActions } from "./BotActions";
import { BotCommands, BotDataAccess, botTabs, useBotCommandTarget } from "./BotCommands";
import { ProfileConnections } from "./ProfileConnections";
import { ProfileApps } from "./RoleAppConnection";
import { ProfileContentView, type ProfileTarget } from "./ProfileUpdates";
import { MyWishlist } from "./MyWishlist";
import { MyBoard } from "./MyBoard";
import { useBoardEditor, type BoardEditor } from "./boardEditor";
import { loadProfile } from "./profileStore";
import { fetchProfileWishlist, useProfileContent } from "./profileContent";
import type { ProfileContentSection } from "./contentTypes";
import { displayActivities } from "@/views/members/activity";
import { ProfileBadges } from "./badges/ProfileBadges";
import { ActivityTab } from "./activity/ActivityTab";
import { MyActions, MyBio, MyHeader, MyNames, MyPickers } from "./editor/MyIdentity";
import { SaveBar } from "./editor/SaveBar";
import { ShowStyles, StylesPanel } from "./editor/StylesPanel";
import { useMyProfile, type MyProfile } from "./editor/useMyProfile";
import { FriendActions, GameFriendSection, RelationshipNotice } from "./Friendship";
import { openPeopleModal } from "./modalHost";
import { useProfileData, useProfileTheme, type ProfileData } from "./useProfileData";
import "./profile.css";

type Tab = "servers" | "friends" | "activity" | ProfileContentSection;

export function openUserProfileModal(userId: string, guildId?: string, initialTab?: Tab, target?: ProfileTarget) {
  openPeopleModal((close) => <RestrictedProfile userId={userId} guildId={guildId} onClose={close}>
    <UserProfileModal userId={userId} guildId={guildId} initialTab={initialTab} target={target} onClose={close} />
  </RestrictedProfile>);
}

function contentTab(id: ProfileContentSection, label: string, unread: boolean): TabBarItem {
  return { id, "aria-label": unread ? t("c4JwHL", { tabName: label }) : undefined, label: <span>{label}{unread && <span className="up-updateDot" aria-hidden />}</span> };
}

function count(value: number | undefined, unknown: MessageKey, none: MessageKey, some: MessageKey) {
  return value === undefined ? t(unknown) : value === 0 ? t(none) : t(some, { count: value });
}

function profileTabs(content: ReturnType<typeof useProfileContent>, self: boolean, requested?: string, mutual?: { friends?: number; servers?: number }) {
  const tabs: TabBarItem[] = [];
  const activity = { id: "activity", label: t("chq59f") };
  if (self) return [contentTab("widgets", t("laViwx"), false), activity, contentTab("wishlist", t("7lZ31J"), false)];
  const servers = { id: "servers", label: count(mutual?.servers, "4lTDZq", "jpY0X5", "eE3oep") };
  const friends = { id: "friends", label: count(mutual?.friends, "0mTJ3j", "n9g3ay", "5s9jl+") };
  const pendingList = requested === "wishlist" && (content.loading || content.failed);
  if (!content.widgets.length && !content.wishlist && !pendingList) {
    tabs.push({ id: "about", label: t("61W33d") }, servers, friends, activity);
  } else {
    if (content.widgets.length) tabs.push(contentTab("widgets", t("laViwx"), content.newWidgetIds.size > 0));
    tabs.push(activity);
    if (content.wishlist || pendingList) tabs.push(contentTab("wishlist", t("7lZ31J"), content.newSkuIds.size > 0));
    tabs.push(friends, servers);
  }
  return tabs;
}

function useProfileNavigation(originalUser: string, initialTab?: Tab, target?: ProfileTarget) {
  const [friends, setFriends] = useState<string[]>([]);
  const [returnTo, setReturnTo] = useState<string>();
  const [chosen, setTab] = useState<string | undefined>(initialTab);
  const [scrollTarget, setScrollTarget] = useState(target);
  const userId = friends.at(-1) ?? originalUser;
  function select(next?: string) {
    setReturnTo(undefined);
    setScrollTarget(undefined);
    setTab(next);
  }
  function openFriend(id: string) {
    setFriends([...friends, id]);
    select();
  }
  function back() {
    setFriends(friends.slice(0, -1));
    setReturnTo(userId);
    setTab("friends");
  }
  return { userId, chosen, scrollTarget, returnTo, nested: friends.length > 0, select, openFriend, back };
}

function useProfileMount(onOpen?: () => void) {
  const main = useRef<HTMLElement>(null);
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (onOpen && !opened.current && main.current?.isConnected) {
      opened.current = true;
      onOpen();
    }
  });
  return main;
}

interface ProfileModalProps {
  userId: string;
  guildId?: string;
  initialTab?: Tab;
  target?: ProfileTarget;
  onOpen?: () => void;
  onClose: () => void;
}

export function UserProfileModal(props: ProfileModalProps) {
  const me = useCurrentUser();
  return me && me.id === props.userId ? <OwnProfile {...props} me={me} /> : <ProfileModal {...props} />;
}

function OwnProfile({ me, ...props }: ProfileModalProps & { me: CurrentUser }) {
  const [guildId, setGuildId] = useState(props.guildId);
  const own = useMyProfile(me, guildId, setGuildId);
  return <ProfileModal {...props} guildId={guildId} originGuild={props.guildId} own={own} />;
}

interface ActivityTarget {
  game?: Extract<ProfileTarget, { currentGame: unknown }>["currentGame"];
  highlights?: Extract<ProfileTarget, { highlightedApplicationIds: unknown }>["highlightedApplicationIds"];
}

function useActivityTarget(target: ProfileTarget | undefined): ActivityTarget {
  const allowSuggestions = useDataConsents(s => !s.saving && !!s.values?.personalization);
  if (typeof target !== "object") return {};
  return {
    game: "currentGame" in target ? target.currentGame : undefined,
    highlights: allowSuggestions && "highlightedApplicationIds" in target && !target.session.aborted ? target.highlightedApplicationIds : undefined,
  };
}

interface IdentityProps {
  data: ProfileData;
  user: User;
  guildId?: string;
  own?: MyProfile;
  detailed: boolean;
  canLeave(leave: () => void): boolean;
  onClose(): void;
}

function ProfileIdentity({ data, user, guildId, own, detailed, canLeave, onClose }: IdentityProps) {
  return <Scroller className="up-modalIdentity">
    {own ? <MyNames own={own}><ProfileBadges data={data} tips /></MyNames> : <ProfileName data={data} large />}
    {user.bot && <BotActions data={data} guildId={guildId} onClose={onClose} />}
    <RelationshipNotice userId={user.id} />
    {!data.isSelf && <FriendActions user={user} onClose={onClose} />}
    {own ? <><MyActions own={own} onClose={onClose} /><MyBio own={own} /></> : detailed && <ProfileBio data={data} full />}
    <GameFriendSection userId={user.id} />
    <MemberSince data={data} guildId={guildId} />
    {guildId != null && <ProfileRoles data={data} guildId={guildId} />}
    {detailed && <ProfileConnections accounts={data.profile?.connected_accounts} />}
    {detailed && <ProfileApps data={data} onClose={onClose} canLeave={canLeave} />}
    {!data.isSelf && <ProfileNote userId={user.id} />}
  </Scroller>;
}

interface OwnBoardProps {
  data: ProfileData;
  user: User;
  guildId?: string;
  editor: BoardEditor;
  target: ActivityTarget;
  onClose(): void;
}

function OwnBoard({ data, user, guildId, editor, target, onClose }: OwnBoardProps) {
  if (data.loading) return <Spinner />;
  if (data.failed) return <>
    <Text variant="body-sm/normal">{t("+W59o5")}</Text>
    <Button variant="secondary" onClick={() => void loadProfile(user.id, guildId, !!user.bot, "modal")}>{t("7NqTJn")}</Button>
  </>;
  return <MyBoard user={user} editor={editor} scrollToRotation={!!target.game} highlights={target.highlights} onClose={onClose} />;
}

function ProfileModal({ userId: originalUser, guildId: originalGuild, originGuild = originalGuild, initialTab, target, onOpen, onClose, own }: ProfileModalProps & {
  originGuild?: string; own?: MyProfile;
}) {
  const { userId, chosen, scrollTarget, returnTo, nested, select, openFriend, back } = useProfileNavigation(originalUser, initialTab, target);
  const activityTarget = useActivityTarget(scrollTarget);
  const [main, showMain] = useState(false);
  const guildId = nested || main ? undefined : originalGuild;
  const data = useProfileData(userId, guildId, "modal");
  const art = useProfileLayers(data.profile, "modal", undefined, undefined, own?.look.layers);
  const draftTheme = useProfileTheme(own?.look.themeColors ?? null);
  const theme = own ? draftTheme : data.theme;
  const activities = useActivities(userId);
  const loading = data.loading && !data.profile;
  useEffect(() => { if (loading) announce(t("QR+vBP")); }, [loading]);
  const content = useProfileContent(data, "modal");
  const pane = useProfileMount(onOpen);
  const user = data.user;
  const editor = useBoardEditor(data.isSelf && !data.loading && !data.failed ? data.profile : undefined, data.isSelf ? activityTarget.game : undefined);
  const hasBoard = data.isSelf || content.widgets.length > 0;
  const hasContent = user?.bot || hasBoard || !!content.wishlist;
  const commands = useBotCommandTarget(data);
  const tabs = user?.bot ? botTabs(!!commands, displayActivities(activities).length > 0, data.profile?.mutual_guilds?.length)
    : profileTabs(content, data.isSelf, chosen, {
      friends: data.profile?.mutual_friends_count ?? data.profile?.mutual_friends?.length, servers: data.profile?.mutual_guilds?.length });
  const preferList = !user?.bot && !chosen && !hasBoard && content.wishlist && !displayActivities(activities).length;
  const tab = tabs.find((item) => item.id === chosen)?.id ?? (preferList ? "wishlist" : chosen && !user?.bot ? "activity" : tabs[0].id);
  useLayoutEffect(() => {
    pane.current?.querySelector('[role=tab][aria-selected=true]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab, userId]);
  const canLeave = (leave: () => void) => editor.canLeave(leave) && own?.canLeave() !== false;
  const [styles, showStyles] = useState(() => window.innerWidth > 928);
  useEscapeLayer(() => showStyles(false), !!own && styles && isPhone());
  useEscapeLayer(() => { if (canLeave(back)) back(); }, nested && isPhone());
  if (user == null) return null;
  function openServer(id: string) {
    onClose();
    navigateToGuild(id);
  }
  const originName = originGuild && getMember(originGuild, userId)?.nick;
  const switcher: MenuEntry | undefined = nested || !originGuild || user.bot ? undefined : { type: "item", id: "switch-profile", label: t(main ? "DisZzB" : "GISTta"),
    subtext: t("mn/nW2", { displayName: !main ? displayName(user) : originName || displayName(user) }), action: () => showMain(!main) };
  return <Modal className="up-modal" size="large" onClosing={() => { if (!canLeave(onClose)) return false; }} onClose={onClose}
    aria-label={own ? own.guild ? t("M7OhOF", { guildName: own.guild.name }) : t("egQPgM") : t("3N/J2i")}>
    <div className={cx("up-outer user-profile-modal-v2", theme.className)} style={theme.style}>
      {data.profile?.private && <PrivateProfileBar />}
      <div className="up-inner" key={userId}>
        {own && (styles ? <StylesPanel own={own} collapse={() => showStyles(false)} /> : <ShowStyles expand={() => showStyles(true)} />)}
        <section className="up-modalProfile" style={art.style}>
          {nested && <button type="button" className="up-bannerButton up-back" aria-label={t("13/7kX")} onClick={() => { if (canLeave(back)) back(); }} autoFocus={returnTo == null}><ArrowSmallLeftIcon size="sm" color="currentColor" /></button>}
          {own ? <MyHeader own={own} /> : <ProfileHeader data={data} guildId={guildId} onClose={onClose} modal switchProfile={switcher} />}
          <ProfileIdentity data={data} user={user} guildId={guildId} own={own} detailed={!!hasContent} canLeave={canLeave} onClose={onClose} />
          {art.layers}
        </section>
        <section className="up-modalMain" ref={pane}>
          <TabBar className="up-profileTabs" selected={tab} onSelect={(next) => {
            if (next === tab || tab === "widgets" && !editor.canLeave(() => select(next))) return;
            if (data.isSelf && tab === "widgets") editor.reset();
            select(next);
          }} items={tabs} />
          <Scroller key={`${userId}:${tab}`} className="up-modalTabBody">
            {tab === "widgets" && data.isSelf && <OwnBoard data={data} user={user} guildId={guildId} editor={editor} target={activityTarget} onClose={onClose} />}
            {tab === "wishlist" && data.isSelf && <MyWishlist user={user} profile={data.profile} onClose={onClose} />}
            {tab === "wishlist" && !data.isSelf && content.loading && <Spinner />}
            {tab === "wishlist" && !data.isSelf && content.failed && <Button variant="secondary" onClick={() => void fetchProfileWishlist(userId)}>{t("7NqTJn")}</Button>}
            {!data.isSelf && (tab === "widgets" || (tab === "wishlist" && content.wishlist)) &&
              <ProfileContentView content={content} section={tab} user={user} guildId={guildId} target={typeof scrollTarget === "string" ? scrollTarget : undefined} onClose={onClose} />}
            {tab === "about" && <ProfileBody data={data} guildId={guildId} full onOpen={(next) => select(next ?? "about")} onClose={onClose} />}
            {tab === "servers" && <MutualList data={data} kind="servers" onSelect={openServer} />}
            {tab === "friends" && <MutualList data={data} kind="friends" onSelect={openFriend} focusId={returnTo} />}
            {tab === "activity" && <ActivityTab user={user} name={data.name} self={data.isSelf} hidden={data.ignored || data.relationship?.type === 2} onClose={onClose} />}
            {tab === "commands" && commands && <BotCommands context={commands} full onClose={onClose} />}
            {tab === "data-access" && <BotDataAccess data={data} />}
            {tab !== "about" && <Slot name="user.profile.sections" props={{ user, guildId, member: data.member }} />}
          </Scroller>
        </section>
        {own && <><SaveBar board={editor} own={own} /><MyPickers own={own} /></>}
      </div>
    </div>
  </Modal>;
}
