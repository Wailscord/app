import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { announce } from "@/components/common/announce";
import { useStartupFacts } from "@/stores/startupFacts";
import { useUIState } from "@/views/uiState";
import { Avatar, Badge, Button, Heading, Modal, Scroller, SearchBar, TabBar, Text, TextBadge, cx, openContextMenu, statusLabel } from "@/components/common";
import { Part } from "@/extensions/Part";
import { ChatIcon, ChatPlusIcon, CheckmarkLargeIcon, ChevronSmallRightIcon, CompassIcon, FriendsIcon, MoreVerticalIcon, XSmallIcon } from "@/icons";
import { Slot } from "@/extensions/Slot";
import { ExtensionBoundary } from "@/extensions/Boundary";
import { useContributions } from "@/extensions/registry";
import { t } from "@/i18n";
import { NewDMModal } from "@/views/guilds/NewDMModal";
import { requestErrorText } from "./requestError";
import { useFriendRows } from "./useFriendRows";
import { SteamFriends } from "./SteamFriends";
import { acceptFriendRequest, clearOtherRequests, openPrivateChannel, removeRelationship, sendFriendRequest } from "@/stores/actions";
import { useLurkingStore } from "@/stores/lurking";
import { useHideFriendRequestNotes } from "@/stores/actions/privacy";
import { useOnlineDevice } from "@/stores/presence";
import { getPendingIncomingCount, useIsIgnored } from "@/stores/relationship";
import { DiscordAPIError } from "@/stores/actions/messages";
import { getCurrentUser } from "@/stores/user";
import { UserContextMenu, openUserProfileModal } from "@/views/profile";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { HeaderIcon } from "@/views/channelHeader/HeaderIcon";
import { TextButton } from "@/components/common/TextButton";
import { DMActivity } from "@/views/guilds/DMActivity";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { displayName, userAvatarURL } from "@/utils";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { ActiveNow } from "./ActiveNow";
import { AnniversaryActions, AnniversaryYears, useFriendAnniversaries } from "./anniversaries";
import { useMarkAnniversariesShown } from "./anniversaryBadge";
import { filterFriends, type FriendRow, type FriendsTab } from "./filter";
import { ActionButton, FriendName, RequestNote, RestrictedNotice, run, SectionTitle, ShowAll } from "./RowActions";
import { SuggestionItem } from "./SuggestionItem";
import "@/views/channelHeader/header.css";
import "./friends.css";
import { hidePersonalInformation, hideInstantInvites, redactInvites, useStreamerMode } from "../settings/streamerMode";

const STAFF = 1;

function RowMenu({ closed, children }: { closed(): void; children: ReactNode }) {
  const done = useRef(closed);
  useEffect(() => () => done.current(), []);
  return children;
}

function FriendStatus({ row: { user, status } }: { row: FriendRow }) {
  const ignored = useIsIgnored(user.id);
  if (ignored) return <Text variant="body-sm/normal" color="none">{t("tFY5Zb")}</Text>;
  return <DMActivity user={user} animate={false} large fallback={<Text variant="body-sm/normal" color="none">{statusLabel(presenceToAvatarStatus(status))}</Text>} />;
}

function FriendItem({ row, tab, requestNote, years }: { row: FriendRow; tab: FriendsTab | "other"; requestNote?: string; years?: number }) {
  const { user, relationship: rel } = row;
  const name = displayName(user, null, rel);
  const device = useOnlineDevice(user.id);
  const pending = tab === "pending" || tab === "other";
  const location = tab === "other" ? "Spam requests modal" : "Friends";
  const label = tab === "other" ? rel.user_ignored ? "pO68Oz" : "gp+Ytz" : rel.type === 3 ? "6QQCQ+" : "s/+byI";
  const spoken = rel.type === 3 ? "+YIVE1" : "vrDIev";
  const staff = tab === "pending" && rel.type === 3 && ((getCurrentUser()?.flags ?? 0) & STAFF) !== 0 && (((user.flags ?? 0) | (user.public_flags ?? 0)) & STAFF) !== 0;
  const [active, setActive] = useState(false);
  const menu = (event: React.MouseEvent, friendRow = false) => {
    setActive(true);
    openContextMenu(event, (close) => <RowMenu closed={() => setActive(false)}><UserContextMenu user={user} friendRow={friendRow} onClose={close} /></RowMenu>);
  };
  const click = () => { if (pending) openUserProfileModal(user.id); else run(openPrivateChannel(user.id, true, "Friends")); };
  return <><div className={cx("fp-peopleListItem", active && "fp-active", requestNote && "fp-withRequestNote", years != null && "fp-anniversaryRow")} role="listitem" data-user-id={user.id} onContextMenu={menu}>
    <button className="fp-rowButton" aria-label={t(!pending ? "Qb5Km1" : rel.type === 3 ? "M8NKGR" : "31bBi7", { name })} onClick={click} />
    <div className="fp-rowContent"><div className="fp-listItemContents">
      <div className="fp-userInfo"><Avatar className="fp-avatar" src={userAvatarURL(user, false, 64)} size={32} status={row.status === "offline" && pending ? undefined : presenceToAvatarStatus(row.status)} device={device} aria-label={user.username} />
        <div className="fp-text"><FriendName user={user} name={name} identifier={!pending} />
          <div className="fp-subtext">{!pending ? <FriendStatus row={row} /> : requestNote ? <RequestNote note={requestNote} /> : <Text variant="body-sm/medium" color="text-subtle">{t(label)}</Text>}</div>
          {years && <AnniversaryYears years={years} />}
        </div>
      </div>
      <div className="fp-actions">
        {years ? <AnniversaryActions userId={user.id} /> : pending ? <>
          {staff && <span className="fp-staff"><TextBadge>{t("oMx98L")}</TextBadge></span>}
          {rel.type === 3 && <ActionButton label={t("Zcibdf")} spoken={spoken} name={name} kind="accept" onClick={() => run(acceptFriendRequest(rel, location))}><CheckmarkLargeIcon size="refresh_sm" color="currentColor" /></ActionButton>}
          <ActionButton label={t(rel.type === 3 ? "xuio0C" : "eaq81S")} spoken={spoken} name={name} kind="deny" onClick={() => run(removeRelationship(user.id, location))}><XSmallIcon size="refresh_sm" color="currentColor" /></ActionButton>
        </> : <><ActionButton label={t("g33r/P")} spoken="8ef7X0" name={name} onClick={() => run(openPrivateChannel(user.id, true, "Friends"))}><ChatIcon size="refresh_sm" color="currentColor" /></ActionButton><ActionButton label={t("UKOtz+")} spoken="6Xp33Z" name={name} onClick={(event) => menu(event, true)}><MoreVerticalIcon size="refresh_sm" color="currentColor" /></ActionButton></>}
      </div>
    </div></div>
  </div><div className="fp-divider" /></>;
}

function OtherRequests({ rows, close }: { rows: FriendRow[]; close(): void }) {
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => () => pending.current?.abort(), []);
  async function clear() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setFailed(false);
    try { await clearOtherRequests(rows.map((row) => row.relationship), controller.signal); }
    catch (error) {
      if (!controller.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) setFailed(true);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <Modal title={t("kaYqnm")} subtitle={t("tRxb4H")} onClose={close} className="fp-otherRequests"
    footer={rows.length > 1 && <Button variant="secondary" submitting={busy} onClick={() => void clear()}>{t("O8k7O4")}</Button>}>
    <div role="list" inert={busy}>{rows.map((row) => <FriendItem key={row.user.id} row={row} tab="other" />)}</div>
    {failed && <Text role="alert" color="text-feedback-critical">{t("n6Jo3E")}</Text>}
  </Modal>;
}

const illustrations = {
  add: ["d7b6acd15c57ef27.svg", "d44b0727db0c5052.svg", 376, 162],
  online: ["f81f7017b15478cc.svg", "390f0abb99b8c8a1.svg", 421, 218],
  pending: ["a09cfd7678b20f8c.svg", "4e11cf8e80a816c6.svg", 415, 200],
} as const;

function FriendsEmpty({ tab, search, add, other }: { tab: FriendsTab; search?: boolean; add: () => void; other?: () => void }) {
  const theme = useSyncExternalStore(subscribeAppearance, getEffectiveTheme);
  const [light, dark, width, height] = illustrations[search || tab === "online" ? "online" : tab === "all" || tab === "add" ? "add" : "pending"];
  const copy = search ? t("7sW4h1") : t(tab === "all" ? "Y4vMY8" : tab === "pending" ? "aCYQ+P" : tab === "suggestions" ? "vgI/EF" : "v7HbiQ");
  return <div className="fp-emptyStateContainer"><div className="fp-emptyWrapper">
    <img src={proxied(`https://discord.com/assets/${theme === "light" ? light : dark}`)} alt="" width={width} height={height} className="fp-emptyImage" />
    <Text variant="body-md/normal" color="text-muted" className="fp-emptyText">{copy}</Text>
    {tab === "all" && !search && <Button onClick={add}>{t("w5uwoI")}</Button>}
    {other && <Button variant="secondary" size="small" onClick={other}>{t("rXl8fj")}</Button>}
  </div></div>;
}

function AddFriend() {
  const [username, setUsername] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<ReactNode>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pending.current?.abort(), []);
  const submit = async () => {
    if (pending.current) return;
    let tag = username.trim();
    if (!tag.includes("#") && tag.startsWith("@")) tag = tag.slice(1);
    if (!/^[a-zA-Z0-9_.]+$/.test(tag) && !/^.+?#\d{4}$/.test(tag)) { setError(t("paDJBM")); return; }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError(null); setSuccess(null);
    try {
      await sendFriendRequest(tag, "Add Friend", note.replaceAll("\n", " ").trim(), controller.signal);
      setSuccess(t("Rtl1Ep", { discordTag: tag })); setUsername(""); setNote("");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (err instanceof DiscordAPIError) setError(typeof err.body === "object" && "note" in err.body ? t("ckHwck") : requestErrorText(err, tag));
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  const [, typed] = username.split("#") as [string, string?];
  const suffix = typed != null ? "#0000".slice(typed.length + 1) : "";
  const full = note.length >= 120;
  return <Scroller className="fp-addFriendContent"><header className="fp-addHeader"><Heading level={2} variant="heading-lg/semibold">{t("w5uwoI")}</Heading>
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} autoComplete="off"><div className="fp-addDescription"><Text variant="heading-sm/medium">{t("Rn/sLl")}</Text><img src={proxied("https://discord.com/assets/25c27c1328c986f6.svg")} alt="" /></div>
      <div className={cx("fp-addForm", error != null && "fp-addError", success != null && "fp-addSuccess")}>
        <div className="fp-addInputRow"><input name="add-friend" maxLength={37} autoComplete="off" placeholder={t("qRaqel")} aria-label={t("qRaqel")} value={username} readOnly={busy} aria-invalid={error != null}
          onChange={(e) => { setUsername(e.currentTarget.value); setError(null); setSuccess(null); }} />
          {suffix && <span className="fp-addHint" aria-hidden><span>{username}</span>{suffix}</span>}
          <Button size="small" disabled={busy || username.trim() === ""} submitting={busy} type="submit">{t("PMsq/b")}</Button></div>
        <div className="fp-requestNote"><textarea placeholder={t("Yi6Mpu")} aria-label={t("Yi6Mpu")} value={note} readOnly={busy} maxLength={120} rows={1}
          onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} onChange={(e) => setNote(e.currentTarget.value)} />
          <Text variant="body-sm/normal" color={full ? "text-feedback-critical" : "text-subtle"} className="fp-noteCount">{120 - note.length}</Text></div>
      </div>
      {error != null ? <Text role="alert" variant="body-sm/normal" color="text-feedback-critical" className="fp-formResult">{error}</Text> : success != null ? <Text role="status" variant="body-sm/normal" color="text-feedback-positive" className="fp-formResult">{success}</Text> : <Text variant="body-sm/normal" color="text-subtle" className="fp-formResult">{t("UtfQNw")}</Text>}
    </form></header>
    <Slot name="friends.add" props={{}} />
    <SteamFriends>
      <button className="fp-discover" onClick={() => navigate("/guild-discovery")}>
        <span className="fp-discoverIcon"><CompassIcon size="md" color="var(--white)" /></span>
        <Text variant="body-md/medium" color="text-strong">{t("AhKnz4")}</Text>
        <ChevronSmallRightIcon size="refresh_sm" color="currentColor" />
      </button>
    </SteamFriends>
  </Scroller>;
}

type ExtensionTabId = `ext:${string}`;
type PageTabId = FriendsTab | ExtensionTabId;

const isExtensionTab = (tab: PageTabId): tab is ExtensionTabId => tab.startsWith("ext:");

interface PageTab { id: PageTabId; label: string; spoken?: string; count?: number }

function useTabs(rows: readonly FriendRow[], suggestions: number): PageTab[] {
  const pending = getPendingIncomingCount();
  const friends = rows.some((row) => row.relationship.type === 1);
  const requests = rows.some(({ relationship: { type } }) => type === 3 || type === 4);
  const tabs: PageTab[] = [];
  if (filterFriends(rows, "online", "").length) tabs.push({ id: "online", label: t("b9w3bO") });
  if (friends) tabs.push({ id: "all", label: t("PfjFjR") });
  if (requests) tabs.push({ id: "pending", label: t("p6IHGE"), spoken: t("OAC0Z4", { count: pending }), count: pending });
  if (suggestions) tabs.push({ id: "suggestions", label: t("8rSi1/"), spoken: t("AbMQp7", { count: suggestions }), count: suggestions });
  const extra = useContributions((s) => s.friendsTabs);
  for (const { key, label } of extra) tabs.push({ id: `ext:${key}`, label });
  tabs.push({ id: "add", label: t("j0wbE5") });
  const shown = tabs.map(({ id }) => id).join(",");
  const previous = useRef<string[]>(undefined);
  useEffect(() => {
    for (const { id, label } of tabs) if (previous.current && !previous.current.includes(id)) announce(t("6x49+U", { tabName: label }), "polite");
    previous.current = tabs.map(({ id }) => id);
  }, [shown]);
  return tabs;
}

function FriendList({ rows, tab, others, add }: { rows: readonly FriendRow[]; tab: Exclude<FriendsTab, "add">; others?: () => void; add(): void }) {
  const suggestions = useStartupFacts((s) => s.suggestions);
  useStartupFacts((s) => s.v);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const matches = useMemo(() => filterFriends(rows, tab, query), [rows, tab, query]);
  const years = useFriendAnniversaries(rows, tab === "all");
  useMarkAnniversariesShown([...years.keys()]);
  const hideNotes = useHideFriendRequestNotes();
  const hideInfo = useStreamerMode(hidePersonalInformation);
  const hideInvites = useStreamerMode(hideInstantInvites);
  function requestNote({ relationship }: FriendRow) {
    if (tab !== "pending" || relationship.type !== 3 || hideNotes || hideInfo) return;
    const note = relationship.note?.trim();
    return note && hideInvites ? redactInvites(note) : note;
  }
  const search = query.toLowerCase();
  const suggested = tab !== "suggestions" ? [] : [...suggestions.values()].filter(({ suggested_user: user }) =>
    [user.username, user.global_name].some((name) => name?.toLowerCase().includes(search)));
  const count = matches.length + suggested.length;
  if (!count && !query) return <FriendsEmpty tab={tab} add={add} other={others} />;
  const anniversaries = matches.filter((row) => years.has(row.user.id));
  const sections = tab === "pending" ? [matches.filter((r) => r.relationship.type === 3), matches.filter((r) => r.relationship.type === 4)]
    : anniversaries.length ? [expanded ? anniversaries : anniversaries.slice(0, 5), matches] : [matches];
  return <>
    <RestrictedNotice />
    <div className="fp-searchBar"><SearchBar query={query} onChange={setQuery} onClear={() => setQuery("")} /></div>
    <div className="hiddenVisually" role="status" aria-live="polite">{query && t("xIWGxu", { count })}</div>
    {!count ? <FriendsEmpty tab={tab} search add={add} /> : <Scroller className="fp-peopleList" role="list">
      {suggested.length > 0 && <SectionTitle tab={tab} index={0} count={suggested.length} anniversaries={false} />}
      {suggested.map((row) => <SuggestionItem key={row.suggested_user.id} suggestion={row} />)}
      {sections.map((group, i) => group.length > 0 && <div key={i}>
        <SectionTitle tab={tab} index={i} count={group.length} anniversaries={anniversaries.length > 0} />
        {group.map((row) => <FriendItem key={row.user.id} row={row} tab={tab} requestNote={requestNote(row)}
          years={i === 0 && anniversaries.length > 0 ? years.get(row.user.id) : undefined} />)}
        {i === 0 && anniversaries.length > 5 && <ShowAll expanded={expanded} toggle={() => setExpanded(!expanded)} />}
      </div>)}
      {others && <TextButton variant="secondary" textVariant="body-xs/medium" className="fp-otherLink" onClick={others}>{t("R40bU2")}</TextButton>}
    </Scroller>}
  </>;
}

export function FriendsPage() {
  const { relationships, rows } = useFriendRows();
  const suggestions = useStartupFacts((s) => s.suggestions.size);
  const [creating, setCreating] = useState(false);
  const [selected, setTab] = useState<PageTabId>(() => relationships.some(({ type }) => type >= 1 && type <= 4) ? "online" : "add");
  const extra = useContributions((s) => s.friendsTabs.find(({ key }) => `ext:${key}` === selected));
  const tab = isExtensionTab(selected) ? "all" : selected;
  const generation = useLurkingStore((state) => state.generation);
  const [review, setReview] = useState<number>();
  const others = useMemo(() => tab === "pending" ? filterFriends(rows, "other", "") : [], [tab, rows]);
  const openOthers = others.length ? () => setReview(generation) : undefined;
  useLayoutEffect(() => { if (!others.length || generation !== review) setReview(undefined); }, [others.length, generation, review]);
  const requested = useUIState((s) => s.requestedFriendsTab);
  useLayoutEffect(() => {
    if (!requested) return;
    setTab(requested);
    useUIState.setState({ requestedFriendsTab: null });
  }, [requested]);
  const tabs = useTabs(rows, suggestions);
  return <main className="fp-container" aria-label={t("TdEu5X")}><header className="channelHeader fp-header"><div className="upperContainer">
    <div className="children">
      <div className="iconWrapper"><FriendsIcon size="refresh_sm" className="icon" /></div>
      <div className="titleWrapper"><h1 className="title body-md/medium">{t("TdEu5X")}</h1></div>
      <div className="dot" />
      <TabBar type="top-pill" look="themed" className="fp-tabBar" aria-label={t("TdEu5X")} selected={extra ? selected : tab} onSelect={(id) => { const next = tabs.find((item) => item.id === id); if (next) setTab(next.id); }}
        items={tabs.map(({ id, label, spoken, count }) => ({ id, "aria-label": spoken, label: <>{label}{!!count && <Badge count={count} className="fp-badge" />}</> }))} />
    </div>
    <div className="toolbar fp-toolbar"><HeaderIcon icon={ChatPlusIcon} label={t("HfOgA/")} onClick={() => setCreating(true)} /></div>
  </div></header>
    {creating && <NewDMModal location="Friends" onClose={() => setCreating(false)} />}
    {review === generation && others.length > 0 && <OtherRequests rows={others} close={() => setReview(undefined)} />}
    <div className="fp-tabBody"><div className="fp-peopleColumn">
      {extra ? <Scroller className="fp-peopleList"><ExtensionBoundary key={extra.key} ext={extra.ext}><extra.component /></ExtensionBoundary></Scroller>
        : tab === "add" ? <AddFriend key={generation} /> : <FriendList key={tab} rows={rows} tab={tab} others={openOthers} add={() => setTab("add")} />}
    </div><Part name="friends.activeNow"><ActiveNow rows={rows} /></Part></div>
  </main>;
}
