import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Anchor, AnchoredLayer, Button, ContextMenu, Popout, Scroller, Spinner, Switch, Text, TextInput, Tooltip, useClickOutside, useEscapeLayer, type MenuEntry } from "@/components/common";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { ApplicationFlag, applicationFlags } from "@/discord/applicationFlags";
import { gameIsRestricted } from "@/discord/games";
import { ChannelType } from "@/discord/types";
import { launcherCommandAllowed, type LauncherAccess } from "@/discord/launcherCommands";
import { platformUnsupported } from "@/discord/mainActivity";
import { t, tx } from "@/i18n";
import { ArrowsUpDownIcon, BillIcon, FlagIcon, GroupIcon, LinkIcon, MoreHorizontalIcon, SendMessageIcon, ShopIcon } from "@/icons";
import { appInstallURL, useAppInstallState } from "@/stores/actions/appInstall";
import { executeCommand, fetchAppCommandIndex, useCommandRevision, type ApplicationCommand, type CommandIndex } from "@/stores/actions/composer";
import { canLaunchMainActivity, launchMainActivity } from "@/stores/actions/mainActivity";
import { isThread } from "@/stores/channel";
import type { DeveloperShelf } from "@/stores/developerShelf";
import { authorizeActivityOverride, resetApplicationTestMode, testModeOrigin, useApplicationTestMode, useTestModeAttempt, validActivityOverride } from "@/stores/testMode";
import { useLurkingStore } from "@/stores/lurking";
import { useUser, useUserStore } from "@/stores/user";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { snowflake } from "@/utils/snowflake";
import { ReportApp } from "@/views/chat/message/ReportMessage";
import { AppBanner } from "@/views/discoverApps/AppBanner";
import { AppIcon, DirectoryError } from "@/views/discoverApps/AppCard";
import { AppDescription } from "@/views/discoverApps/AppDescription";
import Install from "@/views/discoverApps/Install";
import { openAppInstall, openAppStore, useActivityDM, useActivityPlay } from "@/views/discoverApps/actions";
import { usePublicApp } from "@/views/discoverApps/usePublicApp";
import { useManagementItems } from "@/views/menus/manageApp";
import { copyText, openModal } from "@/views/menus/shared";
import { closeAppLauncher, selectAppCommand, type AppLaunch } from "./appLauncher";
import { recordAppCommand } from "@/views/expression/pickerSettings";
import { showActionError } from "@/views/menus/alert";
import { commandPath, type SlashCommand } from "./autocomplete/commands";
import type { CommandTarget } from "./commandTargets";
import { installedSelection, launcherCommands, launcherStartLabel, onDemandCommands } from "./launcherCommands";
import { builtinId, commandScore, useLauncherData, type LauncherData } from "./launcherData";
import { BackButton, LauncherHome } from "./LauncherHome";
import "@/views/discoverApps/directory.css";
import "@/views/discoverApps/profile.css";
import "./appLauncher.css";
import { launcherAppCurrent } from "@/stores/launcherCatalog";

interface AppProps { app: DirectoryApplication; target: CommandTarget }
function AppControls({ app, target, data }: AppProps & { data: LauncherData }) {
  const { testMode } = data;
  const manage = useManagementItems(data.groups.get(app.id), target.channel.guild_id, data.revision, closeAppLauncher);
  const owner = useUserStore((s) => s.authSession);
  const developer = useUserSetting(isDeveloperMode);
  const install = useAppInstallState(app);
  if (app.id === builtinId) return null;
  const items: MenuEntry[] = [];
  if (app.storefront_available) items.push({ type: "item", id: "store", label: t("kRvlKJ"), action: () => {
    if (launcherAppCurrent(app, testMode, data.developers)) openAppStore(app, { guildId: target.channel.guild_id });
  } });
  if (install === "available") items.push({ type: "item", id: "add", label: t("NgXl3C"), action: () => {
    if (launcherAppCurrent(app, testMode, data.developers)) openAppInstall(app, target.channel.guild_id);
  } });
  items.push(...manage);
  if (owner) items.push({ type: "item", id: "report", label: t("jhJzez"), color: "danger", icon: FlagIcon,
    action: () => openModal((close) => <ReportApp app={app} owner={owner} source={{ entrypoint: "app_launcher", channelId: target.channel.id }} onClose={close} />) });
  if (developer) items.push({ type: "item", id: "copy-id", label: t("+NP/b2"), action: () => copyText(app.id, t("eNjAah")) });
  const link = app.embedded_surfaces?.includes(0) ? `https://discord.com/activities/${app.id}` : install === "available" ? appInstallURL(app) : undefined;
  return <>
    {link && <Button size="small" variant="overlay-secondary" icon={LinkIcon} aria-label={t("WqhZss")} onClick={() => copyText(link, t("L/PwZf"))} />}
    {!!items.length && <Popout align="right" renderPopout={({ closePopout }) => <ContextMenu inline items={items} aria-label={t("AXIHpV")} onClose={closePopout} />}>
      <Button size="small" variant="overlay-secondary" icon={MoreHorizontalIcon} aria-label={t("AXIHpV")} />
    </Popout>}
  </>;
}

function SendCommand({ command, target }: { command: SlashCommand; target: CommandTarget }) {
  const [busy, setBusy] = useState(false);
  const { available } = command;
  async function send() {
    if (busy || !available?.()) return;
    setBusy(true);
    try {
      await executeCommand(target.channel, command.root, commandPath(command, []), undefined, available, available);
      recordAppCommand(command.root);
      closeAppLauncher();
    } catch (error) {
      showActionError(error);
      setBusy(false);
    }
  }
  return <Button size="small" variant="secondary" icon={SendMessageIcon} iconPosition="end" disabled={busy}
    aria-label={t("UXw6W2", { commandName: command.name })} onClick={() => void send()}>{t("TXNS7S")}</Button>;
}

function CommandRows({ commands, choose, target }: { commands: SlashCommand[]; choose(command: SlashCommand): void; target?: CommandTarget }) {
  return commands.map((command) => <div key={`${command.root.id}:${command.name}`} className="appLaunchRow">
    <button type="button" className="wc-focus-ring" onClick={() => choose(command)}>
      <Text variant="heading-sm/semibold" color="text-strong">/{command.displayName}</Text>
      <Text variant="body-sm/normal" color="text-subtle" lineClamp={2}>{command.description}</Text>
    </button>
    {target && !command.builtin && !command.options.length && <SendCommand command={command} target={target} />}
  </div>);
}

function onDemandPrimary(index: CommandIndex, app: DirectoryApplication, access: LauncherAccess) {
  const indexed = index.applications.find((row) => row.id === app.id);
  if (!indexed) return;
  const entry = indexed.content_classification || !app.content_classification ? indexed :
    { ...indexed, content_classification: app.content_classification };
  return index.application_commands.find((command) => command.type === 4 &&
    launcherCommandAllowed(command, entry, access, false, false));
}

function ActivityButtons({ app, data, primary, play }: {
  app: DirectoryApplication; data: LauncherData; primary: ApplicationCommand; play: NonNullable<ReturnType<typeof useActivityPlay>>;
}) {
  const owner = useUserStore((s) => s.authSession);
  const channel = data.access?.channel;
  const peer = useUser(channel?.type === ChannelType.DM ? channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id : undefined);
  const botDM = channel?.type === ChannelType.DM && (peer ?? channel.recipients?.[0])?.bot;
  const installed = data.groups.get(app.id)?.app.bot;
  const botId = play.channelTarget && !botDM && (!installed || installed.id === app.bot?.id) ? app.bot?.id : undefined;
  const offerDM = useActivityDM(app.id, botId, primary);
  const label = play.action === "start" ? launcherStartLabel(primary) || t("zKX8Nu") : play.label;
  const current = () => owner === useUserStore.getState().authSession && data.revision === useCommandRevision.getState() &&
    launcherAppCurrent(app, data.testMode, data.developers);
  return <div className="appLaunchPlay">
    <Button fullWidth disabled={play.disabled} variant={play.action === "join" ? "success" : "brand"}
      aria-label={t("XjP/R+", { buttonText: label, applicationName: app.name })} onClick={() => {
        if (current()) play.start();
      }}>{label}</Button>
    {offerDM && botId && <Button fullWidth variant="secondary" onClick={() => {
      if (!current() || !canLaunchMainActivity(app, { botId })) return;
      closeAppLauncher();
      launchMainActivity(app.id, {}, { botId });
    }}>{t("AUM8hY")}</Button>}
  </div>;
}

const sortOrders = [{ id: "popular", key: "SzxiqK" }, { id: "name", key: "m8xsti" }] as const;
function CommandOrder({ order, onChange }: { order: string; onChange(order: string): void }) {
  return <Popout position="bottom" align="left" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("Ugo9ud")} onClose={closePopout}
    items={[{ type: "group", label: t("yeYaHf"), items: sortOrders.map(({ id, key }): MenuEntry => (
      { type: "radio", id, label: t(key), checked: order === id, action: () => onChange(id) })) }]} />}>
    <Button size="small" variant="secondary" icon={ArrowsUpDownIcon} aria-label={t("yeYaHf")}>{t(order === "popular" ? "SzxiqK" : "m8xsti")}</Button>
  </Popout>;
}

const empty: SlashCommand[] = [];
function Commands({ app, target, data }: AppProps & { data: LauncherData }) {
  const owner = useUserStore((s) => s.authSession);
  const [order, setOrder] = useState("popular");
  const [intent, setIntent] = useState<{ command: SlashCommand; owner: object; generation: number }>();
  const [confirming, setConfirming] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [loaded, setLoaded] = useState<{ revision: number; index: CommandIndex | null }>();
  const index = loaded?.revision === data.revision ? loaded.index : undefined;
  const group = data.groups.get(app.id);
  const activity = data.testMode?.app.id !== app.id || data.testMode.activity;
  const play = useActivityPlay(activity && app.bot?.id && !isThread(target.channel) ? app : undefined, closeAppLauncher,
    { from: "launcher", channelId: target.channel.id });
  const elsewhere = activity && platformUnsupported(app);
  const available = !group && !data.loading && !data.error && !!owner;
  const install = useAppInstallState(app);
  const onDemand = available && install === "available" && !app.custom_install_url &&
    !!app.integration_types_config?.[1]?.oauth2_install_params;
  const developer = data.developers?.has(app.id) === true;
  const needsIndex = onDemand || (available && (!!play || developer));
  useEffect(() => {
    if (!needsIndex) return;
    let mounted = true;
    const complete = (index: CommandIndex | null) => { if (mounted) setLoaded({ revision: data.revision, index }); };
    void fetchAppCommandIndex(app.id).then(complete, () => complete(null));
    return () => { mounted = false; };
  }, [needsIndex, app.id, data.revision]);
  const primary = group ? group.primary : available && play && index && data.access ? onDemandPrimary(index, app, data.access) : undefined;
  const rows = useMemo(() => group?.commands ?? (onDemand && index && data.access ? onDemandCommands(index, app, data.access) : empty),
    [group, onDemand, index, app, data.access]);
  const { commands, canSort } = useMemo(() => launcherCommands(rows, order), [rows, order]);
  const ads = app.embedded_surfaces?.includes(0) && app.embedded_activity_config?.displays_advertisements;
  const recent = useMemo(() => rows.filter((row) => commandScore(data.commandScores, row) > 0)
    .sort((a, b) => commandScore(data.commandScores, b) - commandScore(data.commandScores, a)).slice(0, 5), [rows, data.commandScores]);
  useEffect(() => {
    if (!confirming || !intent || data.loading) return;
    const current = owner === intent.owner && intent.generation === useLurkingStore.getState().generation &&
      launcherAppCurrent(app, data.testMode, data.developers) && installedSelection(group, intent.command);
    setConfirming(false);
    setIntent(undefined);
    if (current) selectAppCommand(target, current);
    else setUnavailable(true);
  }, [confirming, intent, data.loading, data.testMode, data.developers, app, group, target, owner]);
  function choose(command: SlashCommand) {
    if (!launcherAppCurrent(app, data.testMode, data.developers)) return;
    if (group) selectAppCommand(target, command);
    else if (onDemand && owner) setIntent({ command, owner, generation: useLurkingStore.getState().generation });
  }
  return <>
    {intent && !confirming && <Install app={app} owner={intent.owner} generation={intent.generation}
      close={() => setIntent(undefined)} onUserInstall={() => setConfirming(true)} />}
    {primary && activity && isThread(target.channel) && <Tooltip text={t("ddSR3v")}>
      <div className="appLaunchPlay"><Button fullWidth disabled>{launcherStartLabel(primary) || t("zKX8Nu")}</Button></div>
    </Tooltip>}
    {elsewhere && <Text role="status" variant="body-sm/normal" color="text-subtle">{t("z2YTgJ")}</Text>}
    {play && primary && <ActivityButtons app={app} data={data} primary={primary} play={play} />}
    {(app.is_monetized || ads) && <div className="appLaunchDisclosures">
      {app.is_monetized && <Text variant="body-sm/normal" color="text-subtle"><ShopIcon size="sm" />{t("8z5B2U")}</Text>}
      {ads && <Text variant="body-sm/normal" color="text-subtle"><BillIcon size="sm" />{t("5khEk8")}</Text>}
    </div>}
    {(data.loading || confirming || needsIndex && index === undefined) ? <Spinner /> :
      (data.error || unavailable || needsIndex && index === null) ? <Text className="launchStatus" role="alert">{t("mqn873")}</Text> :
      developer && !primary && !rows.length && (group || index?.application_commands.length === 0) ? <Text className="launchEntryWarning" role="status" variant="body-sm/normal">
        {tx("s/3hjE", { $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}
      </Text> : commands.length > 0 ? <>
        {recent.length > 0 && <div className="appLaunchCommands">
          <div><Text variant="heading-sm/semibold">{t("acSE0h")}</Text></div>
          <CommandRows commands={recent} choose={choose} target={group && target} />
        </div>}
        <div className="appLaunchCommands">
          <div><Text variant="heading-sm/semibold">{t("DUU9L3")}</Text>
            {canSort && <CommandOrder order={order} onChange={setOrder} />}
          </div>
          <CommandRows commands={commands} choose={choose} target={group && target} />
        </div>
      </> : group && !primary && <Text className="launchStatus" variant="body-sm/normal" color="text-muted">{tx("WoQXT6", { applicationName: app.name })}</Text>}
  </>;
}

function ActivityOverride({ id, shelf }: { id: string; shelf: DeveloperShelf }) {
  const active = useApplicationTestMode(() => testModeOrigin(id));
  const pending = useApplicationTestMode((s) => s.authorizing.size > 0);
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState<string>();
  const value = draft ?? active ?? "";
  const enabled = draft != null || active != null;
  const valid = validActivityOverride(value);
  const attempt = useTestModeAttempt();
  async function activate() {
    if (!valid || pending) return;
    setError(undefined);
    const signal = attempt.begin();
    if (await authorizeActivityOverride(shelf, id, value, signal)) setDraft(undefined);
    else if (!signal.aborted) setError(useApplicationTestMode.getState().error ?? t("mqn873"));
  }
  return <div className="launchOverride">
    <div><Text variant="body-md/medium">{t("3TSGuD")}</Text>
      <Switch aria-label={t("3TSGuD")} checked={enabled} disabled={pending} onChange={(on) => {
        if (!on && active && testModeOrigin(id) === active) resetApplicationTestMode();
        setDraft(on ? "" : undefined);
        setError(undefined);
      }} />
    </div>
    {enabled && <>
      <TextInput label={t("9rnmem")} value={value} type="url" placeholder="https://localhost:3000" autoComplete="off" spellCheck={false}
        disabled={pending} onChange={(next) => { setDraft(next); setError(undefined); }}
        error={error ?? (value && !valid ? "Enter an HTTPS origin or a local server address, without a path or query." : undefined)} />
      {active ? <Text variant="body-xs/normal" color="text-subtle">{t("erOqlh")}: {active}. Turning off this override also turns off Test Mode.</Text> :
        <Text variant="body-xs/normal" color="text-subtle">Only use a server you control. Activating this URL turns on Test Mode and replaces any other test app.</Text>}
      {value !== active && <Button size="small" onClick={() => void activate()} disabled={!valid || pending} submitting={pending}>{t("qwuK5I")}</Button>}
    </>}
  </div>;
}

function ActivityTags({ app }: { app: DirectoryApplication }) {
  const count = app.max_participants ?? 0;
  return <div className="appLaunchTags">
    <Text tag="span" variant="body-sm/semibold" color="interactive-text-default"
      aria-label={count > 0 ? t("p/YmkR", { count }) : t("s1vQIL")}>
      <GroupIcon size="xs" />{count > 0 ? `1-${count}` : t("zMNEiF")}
    </Text>
    {app.tags?.map((tag, i) => <Text tag="span" variant="body-sm/semibold" color="interactive-text-default" key={i}>{tag}</Text>)}
  </div>;
}

function Details({ app: source, target, data, back }: AppProps & { data: LauncherData; back(): void }) {
  const test = data.testMode?.app.id === source.id ? data.testMode.app : undefined;
  const record = usePublicApp(source.id === builtinId || test ? undefined : source);
  const app = source.id === builtinId ? source : test ?? record;
  const developer = data.developers?.get(source.id);
  const canEdit = developer && data.access && launcherAppCurrent(developer, data.testMode, data.developers);
  const allowed = data.access && app && !gameIsRestricted(app, data.access.nsfwAllowed) && launcherAppCurrent(app, data.testMode, data.developers);
  const activity = app?.embedded_surfaces?.includes(0);
  const preview = activity && snowflake(app?.embedded_activity_config?.activity_preview_video_asset_id);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return <Scroller ref={ref} tabIndex={-1} type="thin" role="region" className="launchDetail" aria-label={t("4OP4Uk", { applicationName: app?.name ?? source.name })}>
    <div className="appLaunchHeader"><BackButton back={back} />{allowed && <AppControls app={app} target={target} data={data} />}</div>
    {app === undefined ? <Spinner /> : !allowed ? <>
      <DirectoryError />
      {!app && canEdit && data.developers && <div className="appLaunchOverview">
        <Text variant="heading-xl/semibold" lineClamp={1} color="text-strong">{source.name}</Text>
        <ActivityOverride id={source.id} shelf={data.developers} />
      </div>}
    </> : <>
      <AppIcon app={app} size={80} />
      {preview && <AppBanner app={app} mode="detail" teamCover={canEdit ? developer.cover_id ?? null : undefined} />}
      <div className="appLaunchOverview">
        <div className="appLaunchTitle">
          <Text variant="heading-xl/semibold" lineClamp={1} color="text-strong">{app.name}</Text>
          {!!(applicationFlags(app) & ApplicationFlag.Partner) && <Text variant="body-xs/medium" className="appLaunchPartner">{t("LO4f0P")}</Text>}
        </div>
        {activity && <ActivityTags app={app} />}
        {app.description && <AppDescription description={app.description} />}
        {developer && data.developers && <ActivityOverride id={app.id} shelf={data.developers} />}
      </div>
      <Commands app={app} target={target} data={data} />
    </>}
  </Scroller>;
}

export default function AppLauncherPanel({ request, anchor }: { request: AppLaunch; anchor: RefObject<HTMLFormElement | null> }) {
  const { target } = request;
  const [home, setHome] = useState(!request.app);
  const data = useLauncherData(target.channel.id, home);
  function select(app: DirectoryApplication) {
    const mode = data.testMode;
    return { app, generation: mode?.app.id === app.id ? mode.authorizationGeneration : undefined,
      shelf: data.developers?.get(app.id) === app ? data.developers : undefined };
  }
  const [selection, setSelection] = useState(() => request.app && select(request.app));
  const app = selection?.app;
  if (selection?.generation != null && selection.generation !== data.testMode?.authorizationGeneration ||
    selection?.shelf && selection.shelf !== data.developers) {
    setHome(true);
    setSelection(undefined);
  }
  function open(app: DirectoryApplication) {
    if (launcherAppCurrent(app, data.testMode, data.developers)) setSelection(select(app));
  }
  const ref = useRef<HTMLDivElement>(null);
  useEscapeLayer(closeAppLauncher);
  useClickOutside([ref], closeAppLauncher, true, ".appLauncherTrigger, .menuLayer, .modalOuterContainer, .scrim");
  return <AnchoredLayer layerRef={ref} target={anchor} position="top" align="end" autoInvert={false} clampHeight spacing={8}>
    {() => <div className="appLaunchPane" role="dialog" aria-label={t("3CNGLK")}>
      {home && <LauncherHome data={data} voice={request.voice} open={open} hidden={!!app} select={(command) => selectAppCommand(target, command)} />}
      {app && <Details key={app.id} app={app} target={target} data={data} back={() => { setHome(true); setSelection(undefined); }} />}
    </div>}
  </AnchoredLayer>;
}
