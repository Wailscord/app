import { Button, ContextMenu, EmptyState, Heading, Popout, SearchBar, Text, Tooltip, type MenuEntry } from "@/components/common";
import { filterAuthorizedApps, type AppAuthorization, type ConnectedAccount, type ConnectionSetting } from "@/discord/connections";
import { supportsConnectionMetadata } from "@/discord/connectionMetadata";
import { showToast } from "@/extensions/registry";
import { t, tx, useLocale, type TagHandler } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallRightIcon, CircleCheckIcon, CircleInformationIcon, EmbedIcon, GameControllerIcon, GlobeEarthIcon,
  LinkExternalSmallIcon, LinkIcon, MoreHorizontalIcon, XSmallIcon } from "@/icons";
import { Markdown, parseBio } from "@/markdown";
import { contentLink } from "@/markdown/links";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { disconnectAccount, fetchAuthorizedApps, fetchConnectedGames, fetchSettingsConnections, refreshConnection,
  revokeAuthorization, updateSettingsConnection, useAuthorizationRevision, type AuthorizedApp, type SettingsConnection } from "@/stores/actions/connections";
import { blockUser, removeRelationship } from "@/stores/actions/relationships";
import { getChannel } from "@/stores/channel";
import { canReadHistory } from "@/stores/channelAccess";
import { consoleApplications, useConsoleConnectionAuthorization } from "@/stores/consoleConnectionAuthorization";
import { onDispatch } from "@/stores/dispatcher";
import { isBlocked, useRelationshipStore } from "@/stores/relationship";
import { getSelectedChannelId } from "@/stores/selected";
import { useUserStore } from "@/stores/user";
import { refreshed } from "@/stores/copyRefresh";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { applicationIconURL, dateFromId } from "@/utils";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ReportApp } from "@/views/chat/message/ReportMessage";
import { ConnectionDetails } from "@/views/connections/ConnectionDetails";
import { ProviderMark } from "@/views/connections/ProviderMark";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { copyText } from "@/views/menus/shared";
import { authorizedPermissions } from "./authorizedPermissions";
import "./connectedApps.css";
import { isConnectionProvider, pickerProviders, providers } from "./connectionProviders";
import { AccessConfirmation, errorMessage, type ConfirmationProps } from "./AccessConfirmation";
import { AppIdentities, AppTiles, useAppIdentities } from "./AppIdentities";
import { ConnectionToggles } from "./ConnectionToggles";
import { ConnectionUpsell, NitroRewards } from "./ConnectionUpsells";
import { ProtoToggle } from "./controls";
import { useSettingsNavigation } from "./navigation";
import { getEffectiveTheme, subscribeAppearance, useProto } from "./prefs";
import { useSettingsModal } from "./store";
import { SubscriberServers } from "./SubscriberServers";
import { containsInvite, hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "./streamerMode";
import { Category, FieldSet, NavigatorSetting, Panel, SelectSetting } from "./ui";

function useList<T>(load: () => Promise<T[]>, version = 0) {
  const [result, setResult] = useState<{ version: number; items?: T[]; error?: string }>();
  const [revision, setRevision] = useState(0);
  const { items, error } = result?.version === version ? result : {};
  useEffect(() => {
    let active = true;
    load().then((rows) => { if (active) setResult({ version, items: rows }); }, (err) => {
      if (active) setResult({ version, error: errorMessage(err, t("O1iRT8")) });
    });
    return () => { active = false; };
  }, [load, revision, version]);

  function reload() {
    setResult(undefined);
    setRevision((n) => n + 1);
  }
  function replace(item: T, updated?: T) {
    setResult((state) => {
      if (!state?.items || state.version !== version) return state;
      const items = updated == null ? state.items.filter((row) => row !== item) : state.items.map((row) => row === item ? updated : row);
      return { version, items };
    });
  }
  return { items, replace, reload, status: error ? <Retry error={error} retry={reload} /> : <Text role="status" color="text-muted">{t("lfzt24")}</Text> };
}

function Retry({ error, retry, disabled }: { error: string; retry: () => void; disabled?: boolean }) {
  return <div className="connectedAppsRetry">
    <Text role="alert" color="text-feedback-critical" variant="body-sm/normal">{error}</Text>
    <Button size="small" variant="secondary" disabled={disabled} onClick={retry}>{t("w3ND8L")}</Button>
  </div>;
}

function RemoveAccess({ disabled, ...props }: ConfirmationProps & { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="critical-secondary" size="small" disabled={disabled} onClick={() => setOpen(true)}>{props.label}</Button>
    {open && <AccessConfirmation {...props} close={() => setOpen(false)} />}
  </>;
}

function ReconnectAccount({ account }: { account: SettingsConnection }) {
  const { connect, pending, error } = useProviderConnection();
  const provider = account.type === "leagueoflegends" ? "riotgames" : account.type;
  const reconnect: TagHandler = (children, key) => isConnectionProvider(provider)
    ? <button type="button" key={key} disabled={!!pending} onClick={() => void connect(provider)}>{children}</button>
    : <a key={key} href="https://discord.com/settings/connections" target="_blank" rel="noreferrer noopener">{children}</a>;
  return <div className="connectedAccountReconnect">
    <Text variant="body-sm/normal">{account.revoked ? tx("6C4lgA", { $link: reconnect }) : reconnect(t("BDtlDy"), "verify")}</Text>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </div>;
}

const legacyProviders = new Set(["battlenet", "leagueoflegends", "riotgames"]);

interface AccountProps {
  account: SettingsConnection;
  light: boolean;
  saving: boolean;
  onSave: (field: ConnectionSetting, enabled: boolean) => Promise<void>;
  refresh: () => Promise<void>;
  remove: () => Promise<void>;
}

function AccountCard({ account, light, saving, onSave, refresh, remove }: AccountProps) {
  const [unlink, setUnlink] = useState(false);
  const [refreshState, setRefreshState] = useState<"idle" | "pending" | "done" | "failed">("idle");
  const { type, details } = account;
  const [provider, Icon = LinkIcon] = Object.hasOwn(providers, type) ? providers[type] : [type];
  const name = useStreamerMode(hideInstantInvites) ? redactInvites(account.name) : account.name;
  const reconnect = !account.verified || account.revoked;
  const hasMetadata = supportsConnectionMetadata(type);
  const canRefresh = !reconnect && (details || hasMetadata);
  const showStats = details && (details.stats.length > 0 || details.createdAt);
  const removesGrant = account.twoWayLink && ["xbox", "playstation", "playstation-stg", "crunchyroll"].includes(type);
  async function refreshDetails() {
    setRefreshState("pending");
    try { await refresh(); setRefreshState("done"); }
    catch { setRefreshState("failed"); }
  }
  return <section className="connectedAppsEntry" aria-label={`${provider} ${name}`}>
    <header>
      {isConnectionProvider(type) ? <ProviderMark provider={type} light={light} size={32} /> : <Icon size="lg" color="var(--icon-strong)" />}
      <div>
        <div className="connectedAccountName"><Text variant="body-md/semibold" color="text-strong" lineClamp={1}><bdi>{name}</bdi></Text>
          {details?.twitterVerified && <Tooltip text={t("Jebrww")}><CircleCheckIcon size="xs" color="var(--platform-twitter)" /></Tooltip>}
        </div>
        <Text variant="body-xs/normal">{legacyProviders.has(type) ? t("Glhokn", { platformName: provider }) : provider}</Text>
      </div>
      <Button variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("ppppRJ")} disabled={saving} onClick={() => setUnlink(true)} />
    </header>
    <ConnectionUpsell account={account} />
    {canRefresh && <div className="connectedAccountMetadata">
      {showStats ? <ConnectionDetails details={details} /> : <Text variant="body-xs/normal">
        {tx("Up2ni7", { helpdeskUrl: "https://support.discord.com/hc/articles/8063233404823" })}
      </Text>}
      <Button variant="secondary" size="small" aria-label={t("sCkLYH")} disabled={saving || refreshState === "done"} submitting={refreshState === "pending"}
        onClick={() => void refreshDetails()}>{t(refreshState === "done" ? "i4jeWR" : refreshState === "failed" ? "w3ND8L" : showStats ? "wzzjk9" : "LVh3/5")}</Button>
      {refreshState === "failed" && <Text role="alert" color="text-feedback-critical">{t("+gWbn7")}</Text>}
    </div>}
    <ConnectionToggles account={account} saving={saving} onSave={onSave} />
    {reconnect && <ReconnectAccount account={account} />}
    {account.servers.length > 0 && <SubscriberServers account={account} />}
    {unlink && <AccessConfirmation label={t("bsbMVz")} title={t("U5x12f", { name: provider })} close={() => setUnlink(false)} onConfirm={remove}>
      <Text>{t("VgqIPj", { provider })}</Text>
      {removesGrant && <Text>{t("COW3Xn", { platformName: provider })}</Text>}
    </AccessConfirmation>}
  </section>;
}

function AppActions({ grant }: { grant: AuthorizedApp }) {
  const { id } = grant.application;
  const owner = useUserStore((s) => s.authSession);
  const self = useUserStore((s) => s.currentUserId === id);
  const developer = useUserSetting(isDeveloperMode);
  const blocked = useRelationshipStore(() => isBlocked(id));
  const hideInvites = useStreamerMode(hideInstantInvites);
  const [blocking, setBlocking] = useState(false);
  useEffect(() => { if (blocked) setBlocking(false); }, [blocked]);
  const [report, setReport] = useState<{ channelId?: string }>();
  const closeReport = () => setReport(undefined);
  function items(): MenuEntry[] {
    const entries: MenuEntry[] = [];
    if (owner && grant.botName && !self) entries.push(blocked
      ? { type: "item", id: "unblock", label: t("XyHpKH"), action: () => {
        if (owner === useUserStore.getState().authSession && isBlocked(id)) {
          void removeRelationship(id, "UserSettingsAuthedApps").catch(() => showToast(t("O1iRT8"), { kind: "error" }));
        }
      } }
      : { type: "item", id: "block", label: t("l4Emac"), color: "danger", action: () => setBlocking(true) });
    entries.push({ type: "item", id: "report", label: t("+78Pfm"), color: "danger", disabled: !owner, action: () => {
      const channel = getChannel(getSelectedChannelId());
      setReport({ channelId: canReadHistory(channel) ? channel?.id : undefined });
    } });
    if (developer) entries.push({ type: "item", id: "copy-id", label: t("+NP/b2"), action: () => copyText(id, t("eNjAah")) });
    return entries;
  }
  return <>
    <Popout align="right" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("tKobzb")} onClose={closePopout} items={items()} />}>
      <Button size="small" variant="icon-only" icon={MoreHorizontalIcon} aria-haspopup="menu" aria-label={t("UKOtz+")} />
    </Popout>
    {owner && report && <ReportApp app={grant.application} owner={owner} source={{ entrypoint: "authorized_apps_settings", ...report }} onClose={closeReport} />}
    {owner && blocking && grant.botName && !self && !blocked && <AccessConfirmation
      title={t("x5pOn9", { name: hideInvites ? redactInvites(grant.botName) : grant.botName })} label={t("l4Emac")} close={() => setBlocking(false)}
      onConfirm={async () => {
        if (owner !== useUserStore.getState().authSession || isBlocked(id)) throw new DOMException("Inactive account", "AbortError");
        await blockUser(id, "UserSettingsAuthedApps");
      }} />}
  </>;
}

function AppSection({ title, summary, children }: { title: string; summary?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronSmallDownIcon : ChevronSmallRightIcon;
  return <div className="authorizedAppSection">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Text tag="span" variant="heading-xs/medium" color="text-strong">{title}</Text><Chevron size="md" />
    </button>
    {open ? children : summary && <Text variant="body-sm/normal" color="text-subtle">{summary}</Text>}
  </div>;
}

function AppAbout({ description, terms, privacy }: Pick<AuthorizedApp, "description" | "terms" | "privacy">) {
  const nodes = useMemo(() => description && parseBio(description), [description]);
  return <div>
    {nodes && <div className="markup"><Markdown nodes={nodes} /></div>}
    {(terms || privacy) && <div className="authorizedAppLinks">
      {terms && <a {...contentLink(terms)}>{t("lx+Gec")}<LinkExternalSmallIcon size="sm" /></a>}
      {privacy && <a {...contentLink(privacy)}>{t("okSwq9")}<LinkExternalSmallIcon size="sm" /></a>}
    </div>}
  </div>;
}

const consoleIds = new Set<string>([consoleApplications.xbox.id, consoleApplications.playstation.id, "984193235868065795"]);

function AppCard({ grant, saving, remove }: { grant: AuthorizedApp; saving: boolean; remove: () => Promise<void> }) {
  const { application, scopes, connectedGame, disclosures, publisher } = grant;
  const { navigate } = useSettingsNavigation();
  const locale = useLocale();
  const permissions = useMemo(() => authorizedPermissions(scopes), [scopes, locale]);
  const hideInvites = useStreamerMode(hideInstantInvites);
  const name = hideInvites ? redactInvites(application.name) : application.name;
  const description = hideInvites && grant.description ? redactInvites(grant.description) : grant.description;
  const policy = (url?: string) => hideInvites && url && containsInvite(url) ? undefined : url;
  const terms = policy(grant.terms), privacy = policy(grant.privacy);
  const consoleAccount = consoleIds.has(application.id);
  const applicationName = <bdi>{name}</bdi>;
  return <section className="authorizedApp" aria-label={name}>
    <header>
      {application.icon && <img src={applicationIconURL(application.id, application.icon, 40)} alt="" />}
      <div>
        <Heading variant="heading-sm/semibold" lineClamp={1}>{applicationName}</Heading>
        <Text variant="body-sm/normal">{t("yOApCK", { date: dateFromId(grant.id).toLocaleDateString(locale) })}</Text>
      </div>
      <AppActions grant={grant} />
    </header>
    <div className="authorizedAppBody">
      {(description || terms || privacy) && <AppSection title={t("fcYgiY")}>
        <AppAbout description={description} terms={terms} privacy={privacy} />
      </AppSection>}
      {(permissions.length > 0 || disclosures.length > 0) && <AppSection title={t("xrmhRX")} summary={t("nZOS8j", { numPermissions: permissions.length })}>
        <ul>
          {permissions.map((permission, index) => <li key={index}>
            <CircleCheckIcon size="custom" width={18} height={18} color="var(--icon-feedback-positive)" />
            <Text variant="body-sm/normal"><bdi>{hideInvites ? redactInvites(permission) : permission}</bdi></Text>
          </li>)}
          {disclosures.map((notice, index) => {
            const Icon = notice === 1 ? GlobeEarthIcon : EmbedIcon;
            return <li key={index}><Icon size="custom" width={18} height={18} color="var(--icon-subtle)" />
              <Text variant="body-sm/normal">{t(notice === 1 ? "6wPmjo" : "/uOMKZ")}</Text></li>;
          })}
        </ul>
      </AppSection>}
      <footer>
        {(publisher || consoleAccount) && <div className="authorizedAppNotice">
          <CircleInformationIcon size="md" /><Text variant="body-sm/medium">{publisher ? tx("j4B7EW", { applicationName }) : tx("jUhnwb", {
            applicationName, onConnectionPress: "connections",
            $link: (children, key) => <button key={key} type="button" onClick={() => navigate("connected-apps", "connections")}>{children}</button>,
          })}</Text>
        </div>}
        <RemoveAccess label={t("xUqheM")} disabled={saving} onConfirm={remove} title={connectedGame ? tx("paC+US", { applicationName }) : t("DT39A+")}>
          <Text>{tx(connectedGame ? "inM1Yt" : "QWGvxA", { applicationName })}</Text>
          {connectedGame && <Text className="authorizedAppWarning">{t("LY35Zy")}</Text>}
          {consoleAccount && <Text className="authorizedAppWarning">{tx("KRnERi", { applicationName })}</Text>}
        </RemoveAccess>
      </footer>
    </div>
  </section>;
}

const gameListHook: TagHandler = (children, key) =>
  <Text key={key} tag="span" variant="body-sm/normal" color="text-default">{children}</Text>;

function gamesSubtitle(games: AppAuthorization["application"][], hideInvites: boolean) {
  function name(game: AppAuthorization["application"]) {
    return <bdi key={game.id}>{hideInvites ? redactInvites(game.name) : game.name}</bdi>;
  }
  if (games.length === 1) return tx("60IaC2", { gameListHook, gameName: name(games[0]) });
  const game1 = name(games[0]), game2 = name(games[1]);
  return games.length === 2 ? tx("lthjd7", { gameListHook, game1, game2 })
    : tx("RAUmQM", { gameListHook, game1, game2, remaining: games.length - 2 });
}

function gameIcon(game: AppAuthorization["application"], size: number) {
  return game.icon
    ? <img src={applicationIconURL(game.id, game.icon, size)} alt="" width={size} height={size} />
    : <GameControllerIcon size="custom" width={size} height={size} />;
}

function GameMessagingControls() {
  const all = "SLAYER_SDK_RECEIVE_IN_GAME_DMS_ALL";
  const [value, set] = useProto<string>(["privacy", "slayerSdkReceiveDmsInGame"], all);
  return <>
    <ProtoToggle path={["privacy", "allowGameFriendDmsInDiscord"]} title={t("W8JtfT")} subtitle={t("a99KKy")} />
    <SelectSetting title={t("ms+Tme")} subtitle={t("0ryspy")}
      value={value === "SLAYER_SDK_RECEIVE_IN_GAME_DMS_UNSET" ? all : value} onChange={set}
      options={[
        { value: all, label: t("JIFnN9") },
        { value: "SLAYER_SDK_RECEIVE_IN_GAME_DMS_USERS_WITH_GAME", label: t("rRdsk1") },
        { value: "SLAYER_SDK_RECEIVE_IN_GAME_DMS_NONE", label: t("IVRPMX") },
      ]} />
  </>;
}

function ConnectedGamesList() {
  const { items: games, status } = useList(fetchConnectedGames, useAuthorizationRevision());
  const hideInvites = useStreamerMode(hideInstantInvites);
  const { navigate } = useSettingsNavigation();
  return <Category id="connected-games" title={t("RyvebU")}
    subtitle={games?.length ? gamesSubtitle(games, hideInvites) : t("Amr1IZ")}
    badge={games?.length ? <span className="connectedGamesIcons" aria-hidden>
      {gameIcon(games[0], 48)}
      {games[1] && gameIcon(games[1], 40)}
    </span> : undefined}>
    {!games ? status : games.length ? <GameMessagingControls /> : <div className="connectedGamesEmpty">
      <Text variant="body-md/medium" color="text-strong">{t("+0U77d")}</Text>
      <Text variant="body-sm/normal" color="text-muted">{tx("V8wClM", { helpdeskArticle: "https://support.discord.com/hc/articles/27893392334359" })}</Text>
    </div>}
    <FieldSet title={t("rPREPG")}>
      <NavigatorSetting icon={LinkIcon} title={t(refreshed("f6kk+r", "Oeew47"))} subtitle={t("O65dzZ")} onClick={() => navigate("connected-apps", "authorized-apps")} />
    </FieldSet>
  </Category>;
}

export function ConnectedGames() {
  const generation = useAccountSecurityGeneration();
  const hideInfo = useStreamerMode(hidePersonalInformation);
  if (hideInfo) return <Category id="connected-games" title={t("RyvebU")} subtitle={t("Amr1IZ")}>
    <Text color="text-muted">{t("4nXLnE")}</Text>
  </Category>;
  return <ConnectedGamesList key={generation} />;
}

function ConnectionLaunchers({ accounts, light }: { accounts?: ConnectedAccount[]; light: boolean }) {
  const { connect, error, pending } = useProviderConnection();
  const order = useMemo(() => {
    if (!accounts?.length) return pickerProviders;
    const linked = new Set(accounts.map((account) => account.type));
    return pickerProviders.toSorted((a, b) => Number(linked.has(a)) - Number(linked.has(b)));
  }, [accounts]);
  return <FieldSet title={t("t+aGse")}>
    <div className="connectionLaunchers">
      <AppTiles />
      {order.map((provider) => <Tooltip key={provider} text={providers[provider][0]} labelChild={false}>
        <button type="button" aria-label={providers[provider][0]} disabled={!!pending} aria-busy={pending === provider}
          onClick={() => void connect(provider)}><ProviderMark provider={provider} light={light} /></button>
      </Tooltip>)}
    </div>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </FieldSet>;
}

function AuthorizedApps({ grants, saving, remove, accountsLoaded }: {
  grants: AuthorizedApp[]; saving: boolean; remove(grant: AuthorizedApp): Promise<void>; accountsLoaded: boolean;
}) {
  const applicationId = useSettingsModal((s) => s.applicationId);
  const hideInvites = useStreamerMode(hideInstantInvites);
  const [query, setQuery] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const name = query == null && applicationId ? grants.find((row) => row.application.id === applicationId)?.application.name : undefined;
  const term = query ?? (name && (!hideInvites || redactInvites(name) === name) ? name : "");
  const filtered = filterAuthorizedApps(grants, term);
  useLayoutEffect(() => {
    if (applicationId && accountsLoaded && query == null) input.current?.scrollIntoView({ block: "center" });
  }, [applicationId, accountsLoaded, query]);
  if (!grants.length) return <EmptyState title={t("E+SM6T")}>{t("CpPv5l")}</EmptyState>;
  return <>
    <SearchBar inputRef={input} query={term} onChange={setQuery} placeholder={t("5prvKe")} />
    {!filtered.length && <Text role="status" color="text-muted">{t("EVWFNr")}</Text>}
    {filtered.map((grant) => <AppCard key={grant.id} grant={grant} saving={saving} remove={() => remove(grant)} />)}
  </>;
}

function AccessLists() {
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
  const accounts = useList(fetchSettingsConnections);
  const revision = useAuthorizationRevision();
  const apps = useList(fetchAuthorizedApps, revision);
  const identities = useAppIdentities(revision);
  const nonce = useSettingsModal((s) => s.nonce);
  const [saving, setSaving] = useState(false);
  const completed = useConsoleConnectionAuthorization((state) => state.flow?.step === "success" ? state.flow.id : null);
  useEffect(() => onDispatch((event) => {
    if (event.t === "USER_CONNECTIONS_UPDATE") accounts.reload();
  }), []);
  useEffect(() => {
    if (completed !== null) { accounts.reload(); apps.reload(); }
  }, [completed]);
  const total = accounts.items ? accounts.items.length + identities.length : 0;
  async function revoke(grant: AuthorizedApp) {
    await revokeAuthorization(grant);
    accounts.reload();
  }
  return <Panel>
    <Category title={t("3fe7U5")} subtitle={t("U22vw6")} id="connections">
      <ConnectionLaunchers accounts={accounts.items} light={light} />
      <NitroRewards accounts={accounts.items ?? []} />
      {total > 0 && <Heading variant="heading-sm/semibold">{t("AioIGb", { count: total })}</Heading>}
      <AppIdentities identities={identities} grants={apps.items ?? []} remove={revoke} />
      {!accounts.items ? accounts.status : !total ? <EmptyState title={t("aoLS84")}>{t("WenGZ2")}</EmptyState> : accounts.items.map((account) => (
        <AccountCard key={`${account.type}:${account.id}`} account={account} light={light} saving={saving} onSave={async (field, enabled) => {
          setSaving(true);
          try { accounts.replace(account, await updateSettingsConnection(account, field, enabled)); }
          finally { setSaving(false); }
        }} refresh={async () => {
          setSaving(true);
          try { accounts.replace(account, await refreshConnection(account)); }
          finally { setSaving(false); }
        }} remove={async () => {
          await disconnectAccount(account);
          accounts.replace(account);
          apps.reload();
        }} />
      ))}
    </Category>
    <Category title={t("f6kk+r")} id="authorized-apps" subtitle={t("G9JfLg")}>
      {!apps.items ? apps.status : <AuthorizedApps key={nonce} grants={apps.items} saving={saving} accountsLoaded={!!accounts.items} remove={revoke} />}
    </Category>
  </Panel>;
}

export function ConnectedAppsPage() {
  const generation = useAccountSecurityGeneration();
  const hideInfo = useStreamerMode(hidePersonalInformation);
  if (hideInfo) return <Panel>
    <Category title={t("3fe7U5")} id="connections"><Text color="text-muted">Streamer Mode hides your connected accounts.</Text></Category>
    <Category title={t("f6kk+r")} id="authorized-apps"><Text color="text-muted">Streamer Mode hides your authorized apps.</Text></Category>
  </Panel>;
  return <AccessLists key={generation} />;
}
