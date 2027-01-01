import { useEffect, useLayoutEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { Anchor, Button, Clickable, Heading, openContextMenu, Scroller, SearchBar, Spinner, TabBar, Text, useEscapeLayer } from "@/components/common";
import type { Channel, Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ArrowLargeLeftIcon, ChevronSmallRightIcon } from "@/icons";
import { usePhone } from "@/platform/phone";
import { useSideOpener } from "@/router/panes";
import { navigateToGuild } from "@/router";
import { useCan, useGuild } from "@/stores";
import { ackChannel } from "@/stores/readState";
import {
  ALL_CATEGORIES, canManageHubEntry, clearHubSearch, hubSections, loadHubDirectory, searchHub, selectHubCategory, useHubDirectory, type HubEntry,
} from "@/stores/actions/hubDirectory";
import { hubCategories } from "@/stores/actions/hubPresets";
import { joinDirectoryGuild } from "@/stores/actions/lurking";
import { isJoinedGuild } from "@/stores/guild";
import { assetURL } from "@/utils/cdn";
import { guildSplashURL } from "@/utils";
import { Permissions } from "@/utils/permissions";
import { ChannelHeader } from "@/views/channelHeader";
import { GuildBadge } from "@/views/guilds/GuildBadge";
import { showJoinFailure } from "@/views/guilds/joinFailure";
import { MemberList } from "@/views/members";
import { openInviteModal } from "@/views/menus/InviteFriends";
import { showActionError } from "@/views/menus/alert";
import { SearchResultsPanel } from "@/views/search";
import { useChatSidePanel, useUIState } from "@/views/uiState";
import { openAddHubServer } from "./AddServerDialog";
import { EditEntryButton, EntryMenu, EntryMenuButton } from "./EntryMenu";
import { HubGuildIcon } from "./HubGuildIcon";
import "./studentHub.css";

function EntryCard({ entry }: { entry: HubEntry }) {
  const guild = useGuild(entry.guildId);
  const [busy, setBusy] = useState(false);
  const joined = guild != null && isJoinedGuild(guild.id);
  const splash = guildSplashURL({ id: entry.guildId, splash: entry.splash }, 600);
  async function open() {
    if (joined) return navigateToGuild(entry.guildId);
    if (busy) return;
    setBusy(true);
    try { if (await joinDirectoryGuild(entry.guildId)) navigateToGuild(entry.guildId); }
    catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError") && !showJoinFailure(error)) showActionError(error);
    } finally { setBusy(false); }
  }
  const badge = { features: entry.features, premium_tier: 0 };
  return <article className="hubCard" onContextMenu={(event) => openContextMenu(event, (close) => <EntryMenu entry={entry} onClose={close} />)}>
    <div className="hubCardHeader">{splash && <img className="hubCardSplash" alt="" src={splash} />}<HubGuildIcon guild={{ ...entry, id: entry.guildId }} size={40} /></div>
    <div className="hubCardInfo">
      <h3><GuildBadge guild={badge} /><Text tag="span" variant="heading-sm/semibold" color="text-strong">{entry.name}</Text></h3>
      <Text className="hubCardDescription" variant="body-sm/normal">{entry.description}</Text>
      <div className="hubCardCounts">
        {entry.online != null && <Text variant="body-xs/normal" className="online">{t("LC+S+m", { membersOnline: entry.online })}</Text>}
        {entry.members != null && <Text variant="body-xs/normal">{t("zRl6XR", { count: entry.members })}</Text>}
      </div>
      <Button fullWidth variant={joined ? "secondary" : "success"} submitting={busy} onClick={() => void open()}>{t(joined ? "cqWE2Z" : "VJlc0S")}</Button>
    </div>
    <div className="hubCardActions">{canManageHubEntry(entry) && <EditEntryButton entry={entry} />}<EntryMenuButton entry={entry} hideEdit /></div>
  </article>;
}

function Cards({ entries, onAdd }: { entries: HubEntry[]; onAdd?: () => void }) {
  return <div className="hubCards">
    {entries.map((entry) => <EntryCard key={entry.guildId} entry={entry} />)}
    {onAdd && <Clickable className="hubCardAdd" onClick={onAdd}><img alt="" src={assetURL("0b31557cff3db10f.svg")} /><Text variant="body-sm/semibold" color="text-strong">{t("H9jxS1")}</Text></Clickable>}
  </div>;
}

function EmptyHub({ guild, onAdd }: { guild: Guild; onAdd?: () => void }) {
  const row = (image: string, label: string, onClick: () => void) => <Clickable className="hubWelcomeCard" onClick={onClick}>
    <img alt="" src={assetURL(image)} width={24} height={24} /><Text variant="body-sm/semibold" color="text-strong">{label}</Text><ChevronSmallRightIcon size="md" />
  </Clickable>;
  return <div className="hubWelcome">
    <img alt="" src={assetURL("88509e764c4cdeb4.svg")} width={200} />
    <Heading variant="heading-xl/semibold">{tx("vyvrpC", { guildName: guild.name })}</Heading>
    <Text>{t("WypE0i")}</Text>
    {onAdd && row("783f084abb097497.svg", t("hyK15i"), onAdd)}
    {row("26c61c1ac309c2bc.svg", t("L4bwJ9"), () => openInviteModal(guild))}
  </div>;
}

function Results({ channelId, search, onAdd, onBack }: { channelId: string; search: ReactNode; onAdd?: () => void; onBack: () => void }) {
  const { query, results, searching } = useHubDirectory(channelId);
  if (searching) return <Spinner />;
  return <>
    <div className="hubResultsHeader">
      <button type="button" className="hubBack wc-focus-ring" aria-label={t("13/7kX")} onClick={onBack}><ArrowLargeLeftIcon size="md" /></button>
      <Heading variant="heading-xl/semibold" color="text-muted">{tx("UkOHRd", { numResults: results.length, query })}</Heading>
    </div>
    {search}
    {results.length ? <Cards entries={results} /> : <div className="hubNoResults">
      <Heading variant="heading-xl/semibold">{t("6HXiuE")}</Heading>
      <Text>{onAdd ? tx("qWFupn", { addServerHook: (children, key) => <Anchor key={key} onClick={onAdd}>{children}</Anchor> }) : t("vYyEnv")}</Text>
    </div>}
  </>;
}

function Listings({ channelId, search, onAdd }: { channelId: string; search: ReactNode; onAdd?: () => void }) {
  const hub = useHubDirectory(channelId);
  const { newest, rest } = hubSections(hub);
  const all = hub.category === ALL_CATEGORIES;
  const tabs = [{ id: String(ALL_CATEGORIES), label: `${t("hEAa2a")} (${hub.entries?.size ?? 0})` }, ...hubCategories(channelId).map(({ value, label }) => ({
    id: String(value), label: hub.counts[value] == null ? label : `${label} (${hub.counts[value]})`,
  }))];
  return <>
    <header className="hubIntro"><div>
      <Heading variant="heading-xl/semibold">{t("IT7qoC")}</Heading>
      <Text>{t("5PoYts")}</Text>
      {search}
    </div></header>
    <div className="hubCategoryScroller"><TabBar className="hubCategories" items={tabs} selected={String(hub.category)} onSelect={(id) => selectHubCategory(channelId, Number(id))} /></div>
    {newest.length > 0 && <><Text className="hubSection" variant="body-md/semibold">{t("CbaapP")}</Text><Cards entries={newest} /></>}
    {(!all || rest.length > 0) && <>{all && <Text className="hubSection" variant="body-md/semibold">{t("wxbhEe")}</Text>}<Cards entries={rest} onAdd={onAdd} /></>}
  </>;
}

function Directory({ channel, guild }: { channel: Channel; guild: Guild }) {
  const { id } = channel;
  const { entries, query } = useHubDirectory(id);
  const [text, setText] = useState(query), [failed, setFailed] = useState(false);
  const canAdd = useCan(Permissions.SEND_MESSAGES, channel);
  const { category } = useHubDirectory(id);
  useEffect(() => {
    let mounted = true;
    loadHubDirectory(id).catch(() => { if (mounted) setFailed(true); });
    return () => { mounted = false; ackChannel(id); };
  }, [id]);
  const onAdd = canAdd ? () => openAddHubServer(id, category === ALL_CATEGORIES ? undefined : category) : undefined;
  const clear = () => { setText(""); clearHubSearch(id); };
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && text.trim()) void searchHub(id, text);
  }
  const search = <div className="hubSearch" onKeyDown={onKeyDown}><SearchBar size="md" query={text} onChange={setText} onClear={clear} placeholder={t("nL2wKD")} aria-label={t("nL2wKD")} /></div>;
  if (query) return <Results channelId={id} search={search} onAdd={onAdd} onBack={clear} />;
  if (!entries) return failed ? <div className="hubNoResults"><Text>{t("R0RpRX")}</Text><Button onClick={() => { setFailed(false); loadHubDirectory(id).catch(() => setFailed(true)); }}>{t("hDvmYP")}</Button></div> : <Spinner />;
  if (!entries.size) return <EmptyHub guild={guild} onAdd={onAdd} />;
  return <Listings channelId={id} search={search} onAdd={onAdd} />;
}

const showMembers = () => useUIState.setState({ memberListVisible: true });

function DirectorySidebar({ channel, guildId }: { channel: Channel; guildId: string }) {
  const panel = useChatSidePanel(channel);
  const members = useUIState((state) => state.memberListVisible);
  const phone = usePhone();
  useLayoutEffect(() => { if (phone) useUIState.setState({ memberListVisible: false }); }, [phone, channel.id]);
  useEscapeLayer(() => {
    if (panel) useUIState.getState().setSidePanel(channel.id, undefined);
    else useUIState.setState({ memberListVisible: false });
  }, phone && (!!panel || members));
  useSideOpener(phone && !panel ? showMembers : undefined);
  if (panel?.kind === "search") return <SearchResultsPanel channelId={channel.id} search={panel} />;
  return members || panel?.kind === "members" ? <MemberList guildId={guildId} channelId={channel.id} /> : null;
}

export function HubDirectory({ channel }: { channel: Channel }) {
  const guild = useGuild(channel.guild_id);
  if (!guild) return null;
  return <div className="hubPage">
    <ChannelHeader channel={channel} />
    <div className="hubMain">
      <Scroller type="auto" className="hubScroller"><Directory key={channel.id} channel={channel} guild={guild} /></Scroller>
      <DirectorySidebar channel={channel} guildId={guild.id} />
    </div>
  </div>;
}
