import type { ServerEditorProps } from "./ServerEditor";
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { Button, SearchBar, Spinner, Text, useEscapeLayer } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronSmallRightIcon, ClockIcon, RefreshIcon, RobotIcon, SlashBoxIcon, WebhookIcon, type IconProps } from "@/icons";
import { proxied } from "@/platform/native";
import { usePhone } from "@/platform/phone";
import {
  canManageIntegrations, canUnlink, fetchGuildIntegrations, filterIntegrations, showConjureApps, type AppIntegration, type GuildIntegrations,
} from "@/stores/actions/guildIntegrations";
import { useGuildChannels } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { refreshed } from "@/stores/copyRefresh";
import { onDispatch } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { userTag } from "@/utils/names";
import { timestampFromId } from "@/utils/snowflake";
import { AppIcon } from "@/views/discoverApps/AppCard";
import { helpLink } from "@/views/settings/DataUsage";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { CreatorCards, CreatorPanel } from "./CreatorIntegrations";
import { IntegrationApp } from "./IntegrationApp";
import { IntegrationLinks } from "./IntegrationLinks";
import { IntegrationRow } from "./IntegrationRow";
import { useIntegrationWebhooks, WebhookCards, WebhookPanel, type WebhooksState } from "./IntegrationWebhooks";
import { DiscoveryCoachmark } from "@/components/common/DiscoveryCoachmark";
import { dismissCommandMigration, migrateCommandScope, useCommandMigration } from "@/stores/actions/commandMigration";
import { can } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { useRefuse } from "./SaveBar";
import "./integrations.css";

interface Props extends Pick<ServerEditorProps, "onState"> { guild: Guild; directory(): void; closeSettings(): void; busy: boolean; initialAppId?: string; initialPage?: "links"; resetScroll(): void }
type Page = "overview" | "webhooks" | "followed" | "links" | "twitch" | "youtube" | { appId: string };
const titles = { overview: "s69NLF", webhooks: "xOg4SP", followed: "OrV60r", links: "tqtDXC", twitch: "q4pBG3", youtube: "aS6cK4" } as const;
const VERIFIED_BOT = 1 << 16;
const empty: GuildIntegrations = { apps: new Map(), creators: [] };
const artwork = "https://cdn.discordapp.com/assets/content/21f7110f79ffef19fffd9358370afbf23891b43abf872f3c8e77ccc59807b058.svg";

function useIntegrations(guildId: string, enabled: boolean) {
  const [revision, reload] = useReducer((n: number) => n + 1, 0);
  const [result, setResult] = useState<{ revision: number; data?: GuildIntegrations }>();
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    void fetchGuildIntegrations(guildId, () => mounted).then((data) => {
      if (mounted) setResult({ revision, data });
    }, () => { if (mounted) setResult({ revision }); });
    const stop = onDispatch(({ t, d }) => {
      if (t === "USER_CONNECTIONS_UPDATE") { reload(); return; }
      if (t !== "GUILD_INTEGRATIONS_UPDATE" && t !== "INTEGRATION_CREATE" && t !== "INTEGRATION_UPDATE" && t !== "INTEGRATION_DELETE") return;
      if (d && typeof d === "object" && "guild_id" in d && d.guild_id === guildId) reload();
    });
    return () => { mounted = false; stop(); };
  }, [guildId, enabled, revision]);
  const loading = enabled && result?.revision !== revision;
  return { data: enabled ? result?.data ?? empty : empty, loading, error: enabled && !loading && !result?.data, reload };
}

function AppFeatures({ row, webhooks }: { row: AppIntegration; webhooks: number }) {
  const { application: { bot }, scopes } = row;
  const items: [string, ComponentType<IconProps>][] = [];
  if (bot && scopes?.includes("bot")) items.push([t((bot.public_flags ?? 0) & VERIFIED_BOT ? "xxcTGy" : "AOdOYr"), RobotIcon]);
  if (webhooks) items.push([t("6HqDfT", { count: webhooks }), WebhookIcon]);
  if (scopes?.includes("applications.commands")) items.push([t("0hKkS+"), SlashBoxIcon]);
  if (!items.length) return null;
  return <span role="list" aria-label={t("G8u3Jf")} className="integrationFeatures">
    {items.map(([label, Icon]) => <span role="listitem" key={label}><Icon size="xs" />{label}</span>)}
  </span>;
}

function Apps({ guild, apps, hooks, open, busy, directory }: Pick<Props, "guild" | "busy" | "directory"> & {
  apps: GuildIntegrations["apps"]; hooks: WebhooksState; open(page: Page): void;
}) {
  const [query, setQuery] = useState("");
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme) === "light";
  const first = useRef<HTMLSpanElement>(null);
  const migrating = useCommandMigration((state) => state.dismissed[guild.id] ? undefined : state.pending[guild.id]);
  useEffect(() => {
    if (can(Permissions.ADMINISTRATOR, guild)) void migrateCommandScope(guild.id).catch(() => { });
  }, [guild]);
  const shown = filterIntegrations(apps.values(), apps.size > 4 ? query : "");
  let separate = false;
  if (showConjureApps(guild.id)) {
    for (const row of apps.values()) if (row.application.conjure_project_id != null) { separate = true; break; }
  }
  const projects: ReactNode[] = [], normal: ReactNode[] = [];
  const unmigrated = shown.find((row) => migrating?.includes(row.id));
  for (const row of shown) {
    const { id, application, user } = row;
    const timestamp = timestampFromId(id);
    const info = user ? t("Nu9sat", { timestamp, user: userTag(user) }) : t("gcdJ8J", { timestamp });
    const section = separate && application.conjure_project_id != null ? projects : normal;
    section.push(<IntegrationRow key={id} name={application.name} icon={<AppIcon app={application} size={48} />}
      details={<><ClockIcon size="xs" />{info}<AppFeatures row={row} webhooks={hooks.applications.get(application.id)?.length ?? 0} /></>} onClick={() => open({ appId: application.id })}
      trailing={<><span ref={row === unmigrated ? first : undefined}><Text tag="span" variant="body-sm/normal">{t("Z/qRnM")}</Text></span><ChevronSmallRightIcon size="custom" width={10} height={10} /></>} />);
  }
  const search = apps.size > 4 && <SearchBar className="integrationSearch" query={query} onChange={setQuery} placeholder={t("5prvKe")} />;
  const ordinary = normal.length > 0 || !projects.length;
  return <>
    <DiscoveryCoachmark target={first} shown={!!unmigrated} position="bottom" title={t("ufFDiC")} body={t("TyMJwC")} onClose={() => dismissCommandMigration(guild.id)} />
    {separate && search}
    {ordinary && <section>
      <Text variant="heading-sm/semibold" className="integrationSubheading">{t("pUBKht")}</Text>
      {!separate && search}
      {normal}
      {apps.size === 0 ? <div className="integrationEmpty">
        <img alt="" width={249} height={140} src={proxied(artwork)} />
        <Text variant="heading-xl/semibold">{t("nQQeFM")}</Text>
        <Text variant="body-sm/normal">{tx("snvKU3", { handleGoToAppDirectory: "directory", $link: (children, key) =>
          <button type="button" className="integrationLink wc-focus-ring" key={key} disabled={busy} onClick={directory}>{children}</button> })}</Text>
      </div> : !shown.length && <div className="integrationEmpty" role="status">
        <img alt="" width={256} height={72} src={assetURL(light ? "35c8990288849b40.svg" : "9d2bd46b521600c7.svg")} />
        <Text variant="body-sm/normal" color="text-muted">{t("EVWFNr")}</Text>
      </div>}
    </section>}
    {projects.length > 0 && <>
      {ordinary && <hr />}
      <section>
        <Text variant="heading-sm/semibold" className="integrationSubheading">{t("EPSYTs")}</Text>
        {projects}
      </section>
    </>}
  </>;
}

function Panels({ guild, busy, directory, closeSettings, manage, initialAppId, initialPage, resetScroll, onState }: Props & { manage: boolean }) {
  const [page, open] = useState<Page>(() => manage && initialAppId ? { appId: initialAppId } : initialPage ?? "overview");
  useLayoutEffect(resetScroll, [resetScroll, page]);
  const [editor, setEditor] = useState({ dirty: false, busy: false });
  useLayoutEffect(() => { onState(editor); }, [onState, editor]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  const { data, loading, error, reload } = useIntegrations(guild.id, manage);
  const ids = useMemo(() => new Set(data.apps.keys()), [data.apps]);
  const hooks = useIntegrationWebhooks(guild, ids);
  const channels = useGuildChannels(guild.id);
  const selectLinks = useShallow(() => channels.filter(canUnlink));
  const links = useAccess(() => selectLinks(undefined));
  const app = typeof page === "object" ? data.apps.get(page.appId) : undefined;
  const missing = typeof page === "object" ? !app : page === "links" ? links.length === 0 :
    (page === "youtube" || page === "twitch") && !data.creators.some((row) => row.type === page);
  useEffect(() => { if (missing && !loading && !error) open("overview"); }, [missing, loading, error]);
  const refuse = useRefuse(editor.dirty);
  const back = () => {
    if (editor.dirty) refuse();
    else if (!editor.busy) open("overview");
  };
  useEscapeLayer(back, usePhone() && page !== "overview");
  const heading = typeof page === "object" ? app?.application.name : t(titles[page]);
  const header = <div className="integrationBreadcrumb">
    {page !== "overview" && <><button type="button" disabled={editor.busy} onClick={back} className="wc-focus-ring">{t("s69NLF")}</button><ChevronSmallRightIcon size="sm" /></>}
    <Text variant="heading-lg/semibold" color="text-strong" lineClamp={1}>{heading}</Text>
  </div>;
  if (error) return <>{header}<Text role="alert">{t("mqn873")}</Text>
    <Button variant="secondary" onClick={reload}>{t("w3ND8L")}</Button></>;
  if (loading || missing) return <>{header}<Spinner /></>;
  return <>{header}
    {page === "overview" && <>
      <Text variant="body-sm/normal">{tx("FnZEJs", { helpdeskArticle: "360045093012", $link: helpLink })}</Text>
      <hr />
      <div className="integrationCards">
        <WebhookCards state={hooks} open={open} />
        {!!links.length && <IntegrationRow name={t(refreshed("tqtDXC", "0qbdVt"))} details={t("puxS4+", { count: links.length })}
          icon={<RefreshIcon size="md" />} onClick={() => open("links")} />}
        {manage && <CreatorCards guild={guild} integrations={data.creators} open={open} />}
      </div>
      {manage && <Apps guild={guild} apps={data.apps} hooks={hooks} busy={busy} directory={directory} open={open} />}
    </>}
    {app && <IntegrationApp key={app.id} guild={guild} row={app} apps={data.apps} hooks={hooks} onState={setEditor} closeSettings={closeSettings} removed={() => { open("overview"); reload(); }} />}
    {page === "links" && <IntegrationLinks channels={links} />}
    {(page === "webhooks" || page === "followed") && <WebhookPanel state={hooks} section={page} onState={setEditor} />}
    {(page === "twitch" || page === "youtube") && <CreatorPanel guild={guild} integrations={data.creators} provider={page} reload={reload} onState={setEditor} />}
  </>;
}

export default function Integrations(props: Props) {
  const [owner] = useState(useUserStore.getState().authSession);
  const valid = useUserStore((s) => owner && s.authSession === owner);
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  const manage = useAccess(() => canManageIntegrations(props.guild.id));
  if (!valid || generation == null) return <Text role="alert">{t("RW4lJz")}</Text>;
  return <div className="guildIntegrations"><Panels key={`${generation}:${props.guild.id}:${manage}`} {...props} manage={manage} /></div>;
}
