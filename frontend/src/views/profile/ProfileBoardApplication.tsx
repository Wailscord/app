import { useEffect, useState, type ReactNode } from "react";
import { ContextMenu, MenuItem, Text, type MenuPosition } from "@/components/common";
import { canonicalGameId, canOpenGameProfile, gameIsRestricted, type ApplicationRecord, type GameRecord } from "@/discord/games";
import { t, useLocale } from "@/i18n";
import { FlagIcon, GameControllerIcon, MoreHorizontalIcon, RetryIcon } from "@/icons";
import { parserFor, RULES } from "@/markdown/parser";
import { MarkdownNodes } from "@/markdown/render";
import { proxied } from "@/platform/native";
import { api } from "@/stores/actions/messages";
import { codedLinkSession } from "@/stores/codedLinks";
import { useGameRecord } from "@/stores/actions/statusGames";
import { getApplication, useApplications } from "@/stores/applications";
import { useCurrentUser } from "@/stores/user";
import { applicationIconURL, cdnSize } from "@/utils";
import { openGameProfile } from "@/views/gameProfile/open";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { discordMediaURL } from "@/utils/externalURL";
import type { ProfileWidget } from "./contentTypes";
import { widgetName } from "./profileContent";

const parseLinks = parserFor({
  text: RULES.text,
  link: {
    ...RULES.link,
    match: (source, state, previous) => previous.endsWith("!") ? null : RULES.link.match(source, state, previous),
  },
});

function appText(value: string) {
  if (!value.includes("](")) return value;
  const nodes = parseLinks(value, { inline: true, allowLinks: true });
  return <MarkdownNodes nodes={nodes} />;
}

interface Identity {
  user_id?: string;
  application_id: string;
  profile?: {
    username?: string;
    data?: { primary?: Record<string, unknown>; dynamic?: { name: string; type: number; value: unknown }[] };
  };
}
interface Field {
  value_type: string;
  presentation_type: string;
  value: string;
  fallback?: Field;
}
interface Surface {
  layout: string;
  components: Record<string, { fields: Record<string, Field> }>;
}
export interface WidgetConfig {
  status?: string;
  application_id?: string;
  surfaces?: { widget_top?: Surface; widget_bottom?: Surface; activity_accessory?: Surface; mini_profile?: Surface };
  resolved_assets?: { key: string; asset_id: string; metadata?: { width?: number; is_animated?: boolean } }[];
}
export type Profile = NonNullable<Identity["profile"]>;

export function useBoardIdentities(userId: string, widgets: ProfileWidget[], hidden: boolean) {
  const key = hidden ? "" : widgets.flatMap(({ data }) => data.type === "application" ? [data.application_id] : []).join(",");
  return useWidgetIdentities(userId, key);
}

async function readIdentities(userId: string, key: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const response = await api<{ identities: Identity[] }>("GET", `/users/${userId}/application-identities`,
    undefined, { with_profiles: ["true"] }, undefined, signal);
  if (signal.aborted || !Array.isArray(response?.identities)) return;
  const ids = new Set(key.split(","));
  const profiles = new Map<string, Profile>();
  for (const identity of response.identities) {
    if (identity?.profile && ids.has(identity.application_id) && (identity.user_id == null || identity.user_id === userId)) {
      profiles.set(identity.application_id, identity.profile);
    }
  }
  return profiles;
}

interface Lookup {
  controller: AbortController;
  signal: AbortSignal;
  profiles: ReturnType<typeof readIdentities>;
  viewers: number;
}
const visibleIdentities = new Map<string, Lookup>();

export function useWidgetIdentities(userId: string, key: string) {
  const login = codedLinkSession();
  const id = `${userId}:${key}`;
  const [result, setResult] = useState<{ id: string; signal: AbortSignal; profiles: Map<string, Profile> }>();
  useEffect(() => {
    if (!key || !/^\d+$/.test(userId)) { setResult(undefined); return; }
    let request = visibleIdentities.get(id);
    if (!request || request.signal.aborted) {
      const controller = new AbortController();
      const signal = AbortSignal.any([controller.signal, login]);
      const profiles = Promise.resolve().then(() => readIdentities(userId, key, signal));
      request = { controller, signal, profiles, viewers: 0 };
      visibleIdentities.set(id, request);
    }
    const { signal } = request;
    request.viewers++;
    let active = true;
    void request.profiles.then(profiles => {
      if (active && !signal.aborted && profiles) setResult({ id, signal, profiles });
    }, () => { if (active) setResult(undefined); });
    return () => {
      active = false;
      if (--request.viewers === 0) {
        request.controller.abort();
        if (visibleIdentities.get(id) === request) visibleIdentities.delete(id);
      }
    };
  }, [id, key, userId, login]);
  return result?.id === id && !result.signal.aborted ? result.profiles : undefined;
}

function duration(ms: number, locale: string) {
  const parts: string[] = [];
  for (const [unit, scale] of [["hour", 3600000], ["minute", 60000], ["second", 1000], ["millisecond", 1]] as const) {
    const amount = Math.floor(ms / scale);
    ms %= scale;
    if (amount || (!parts.length && scale === 1)) parts.push(amount.toLocaleString(locale, { style: "unit", unit, unitDisplay: "narrow" }));
  }
  return parts.join(" ");
}

interface WidgetFields {
  text(field?: Field): string | undefined;
  image(field?: Field, className?: string): ReactNode;
  value(field?: Field): string | number | undefined;
}

function fieldsFor(profile: Profile, config: WidgetConfig, id: string, locale: string, hideInvites: boolean, accessory = false): WidgetFields {
  const values = new Map<string, unknown>();
  if (typeof profile.username === "string") values.set("username", profile.username);
  for (const [key, value] of Object.entries(profile.data?.primary ?? {})) values.set(key, value);
  const dynamic = profile.data?.dynamic;
  if (Array.isArray(dynamic)) for (const field of dynamic) {
    if (field && (field.type === 1 && typeof field.value === "string" || field.type === 2 && typeof field.value === "number" ||
      field.type === 3 && field.value && typeof field.value === "object")) values.set(field.name, field.value);
  }
  function value(field?: Field, fallback = true): string | number | undefined {
    if (!field || typeof field.value !== "string") return;
    const { value_type: type, presentation_type: kind, value: key } = field;
    if (type === "application_asset" && kind === "image") {
      const assets = config.resolved_assets;
      const asset = Array.isArray(assets) && assets.find((item) => item?.key === key);
      if (!asset || !/^\d+$/.test(asset.asset_id)) return;
      const size = cdnSize(asset.metadata?.width ?? 256);
      return proxied(`https://cdn.discordapp.com/app-assets/${id}/${asset.asset_id}.webp?size=${size}${asset.metadata?.is_animated ? "&animated=true" : ""}`);
    }
    const raw = type === "data" ? values.get(key) : type === "custom_string" && kind === "text" ? key : undefined;
    if (kind === "text" && typeof raw === "string") return hideInvites ? redactInvites(raw) : raw;
    if (typeof raw === "number" && Number.isFinite(raw)) {
      if (kind === "number") return raw;
      if (kind === "duration") {
        const ms = key === "playtime_hours" ? Math.floor(raw * 3600000) : raw;
        if (Number.isFinite(ms)) return accessory ? ms : duration(Math.max(0, ms), locale);
      }
    }
    if (kind === "image" && raw && typeof raw === "object" && "proxy_url" in raw && typeof raw.proxy_url === "string" &&
      "width" in raw && Number(raw.width) > 0 && "height" in raw && Number(raw.height) > 0) {
      const url = discordMediaURL(raw.proxy_url);
      if (url) return proxied(url);
    }
    if (type === "data" && fallback && field.fallback && (field.fallback.presentation_type === kind ||
      accessory && kind !== "image" && field.fallback.presentation_type !== "image")) return value(field.fallback, false);
  }
  const numbers = new Intl.NumberFormat(locale, { notation: "compact", roundingMode: "floor", roundingPriority: "morePrecision",
    maximumSignificantDigits: 2, maximumFractionDigits: 0 });
  function text(field?: Field) {
    if (!field || field.presentation_type === "image") return;
    const result = value(field);
    return typeof result === "number" ? numbers.format(result) : result;
  }
  function image(field?: Field, className?: string) {
    if (field?.presentation_type !== "image") return null;
    const url = value(field);
    return typeof url === "string" && url ? <img alt="" className={className} src={url} draggable={false} /> : null;
  }
  return { text, image, value };
}

export function activityStat(profile: Profile, config: WidgetConfig, id: string, locale: string, hideInvites: boolean) {
  const surface = config.surfaces?.activity_accessory;
  if (config.application_id !== id || surface?.layout !== "activity_accessory_stat") return;
  const stat = surface.components?.stat?.fields;
  if (!stat) return;
  const fields = fieldsFor(profile, config, id, locale, hideInvites, true);
  const label = fields.text(stat.label);
  const text = fields.text(stat.text);
  if (!label && !text) return;
  return { icon: fields.image(stat.icon), label, text: text || "\u2013" };
}

export function miniProfileStat(profile: Profile, config: WidgetConfig, id: string, locale: string, hideInvites: boolean) {
  const surface = config.surfaces?.mini_profile;
  if (config.application_id !== id || config.status != null && config.status !== "published" || !surface?.components) return;
  const hero = surface.layout === "mini_profile_hero_stat";
  if (!hero && surface.layout !== "mini_profile_contained_stat") return;
  const stat = surface.components.stat?.fields;
  if (!stat) return;
  const fields = fieldsFor(profile, config, id, locale, hideInvites);
  const label = fields.text(stat.label), value = fields.text(stat.text);
  if (!label && !value) return;
  const artwork = surface.components[hero ? "hero_image" : "contained_image"]?.fields?.image;
  return { text: `${label ? `${label}: ` : ""}${value || "–"}`, icon: fields.image(stat.icon),
    art: fields.image(artwork, hero ? "acp-hero" : "acp-contained") };
}

function AppBottom({ surface, fields }: { surface: Surface; fields: WidgetFields }) {
  const { text, image, value } = fields;
  const { components, layout } = surface;
  if (layout === "widget_bottom_stats") return <div className="up-boardStats">{[1, 2, 3, 4, 5, 6].map((n) => {
    const stat = components[`stat_${n}`]?.fields;
    const data = text(stat?.value);
    if (data == null) return null;
    return <div key={n} style={{ gridColumn: (n - 1) % 3 + 1, gridRow: Math.ceil(n / 3) }}>
      <div className="up-boardValue"><Text variant="body-sm/medium" lineClamp={2}>{appText(data)}</Text>{image(stat.icon)}</div>
      <Text variant="body-xs/normal" color="text-subtle" lineClamp={2}>{text(stat.label)}</Text>
    </div>;
  })}</div>;
  if (layout === "widget_bottom_collection") return <div className="up-boardCollection">{[1, 2, 3, 4].map((n) => {
    const item = components[`item_${n}`]?.fields;
    if (!item) return null;
    return <div key={n} className="up-boardItem">{image(item.image)}<div>
      <Text variant="body-sm/medium" lineClamp={2}>{text(item.name)}</Text>
      <Text variant="body-xs/medium" lineClamp={2} color="text-subtle">{text(item.description)}</Text>
    </div></div>;
  })}</div>;
  if (layout !== "widget_bottom_progress") return null;
  const objective = components.objective?.fields;
  const progress = components.progress?.fields;
  const current = value(progress?.current), max = value(progress?.max);
  const name = text(objective?.name);
  const percent = typeof current === "number" ? Math.max(0, Math.min(100, Math.round(100 * current / (typeof max === "number" && max > 0 ? max : 1)))) : null;
  return <div className="up-boardItem up-boardGoal">{image(objective?.image)}<div>
    {percent != null && <div className="up-boardTrack" role="progressbar" aria-label={name} aria-valuetext={t("2L/ygS", { percent: Math.round(percent) })} aria-valuenow={percent}><div style={{ width: `${percent}%` }} /></div>}
    <div className="up-boardGoalText"><Text variant="heading-xs/medium" lineClamp={2}>{name}</Text>
      {percent != null && <Text variant="body-sm/medium">{typeof max === "number" ? `${current}/${max}` : `${percent}%`}</Text>}
    </div>
    <Text variant="body-xs/medium" lineClamp={2} color="text-subtle">{text(objective?.description)}</Text>
  </div></div>;
}

export interface WidgetRefresh { pending: boolean; run(): void }

interface AppProps {
  widget: ProfileWidget;
  footer?: (application: ApplicationRecord) => ReactNode;
  applicationId: string;
  title: (name: ReactNode) => ReactNode;
  profile?: Profile;
  passive?: boolean;
  refresh?: WidgetRefresh;
  report?: (application: ApplicationRecord) => void;
}

export function useWidgetConfig(id: string | undefined) {
  const [result, setResult] = useState<{ id: string; config?: WidgetConfig }>();
  useEffect(() => {
    if (!id || !/^\d+$/.test(id)) return;
    let active = true;
    api<WidgetConfig[]>("GET", `/applications/${id}/widget-configs`).then((configs) => {
      if (active && Array.isArray(configs)) setResult({ id, config: configs.find((row) => row && (row.status == null || row.status === "published") &&
        (row.application_id == null || row.application_id === id)) });
    }, () => { if (active) setResult(undefined); });
    return () => { active = false; };
  }, [id]);
  return result?.id === id ? result?.config : undefined;
}

function AppSurface({ widget, title, profile, passive, report, refresh, application, game, footer }: AppProps & { application: ApplicationRecord; game?: GameRecord }) {
  const viewer = useCurrentUser();
  const id = application.id;
  const config = useWidgetConfig(id);
  if (!profile || !config || !viewer) return null;
  const open = !passive && game && canOpenGameProfile(game, viewer.nsfw_allowed) ? () => openGameProfile(game.id, { game }) : undefined;
  return <ApplicationWidget application={application} name={widgetName(widget)} config={config} profile={profile} title={title} open={open} refresh={refresh}
    report={report && (() => report(application))} footer={footer?.(application)} />;
}

export function ApplicationWidget({ application, name: label, config, profile = {}, title, open, report, refresh, footer }: {
  footer?: ReactNode; refresh?: WidgetRefresh;
  application: ApplicationRecord; name?: ReactNode; config: WidgetConfig; profile?: Profile; title?: AppProps["title"]; open?: () => void; report?: () => void;
}) {
  const [menu, setMenu] = useState<MenuPosition>();
  const hideInvites = useStreamerMode(hideInstantInvites);
  const locale = useLocale();
  const id = application.id;
  const top = config.surfaces?.widget_top, bottom = config.surfaces?.widget_bottom;
  if (!top?.components || !bottom?.components) return null;
  const fields = fieldsFor(profile, config, id, locale, hideInvites);
  const { text, image } = fields;
  const hero = top.layout === "widget_top_hero";
  if (!hero && top.layout !== "widget_top_contained") return null;
  const artwork = top.components[hero ? "hero_image" : "contained_image"]?.fields?.image;
  const name = <>{application.icon && /^[\w-]+$/.test(application.icon) && <img alt="" width={16} height={16} src={applicationIconURL(id, application.icon, 16)} />}{label}</>;
  return <>
    <div className="up-boardAppTop">
      {title && <div className="up-boardAppHeader">
        {title(open ? <button className="up-boardLink wc-focus-ring" type="button" onClick={open}>{name}</button> : name)}
        {(open || report || refresh) && <button className="up-boardMenu wc-focus-ring" type="button" aria-label={t("xpSHSk")} aria-haspopup="menu" aria-expanded={!!menu} onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setMenu({ x: rect.right, y: rect.top });
        }}><MoreHorizontalIcon size="sm" color="currentColor" /></button>}
        {menu && <ContextMenu position={menu} className="up-boardAppMenu" onClose={() => setMenu(undefined)} aria-label={t("xpSHSk")}>
          {open && <MenuItem id="view-game-profile" icon={GameControllerIcon} label={t("ajHoOr")} action={open} />}
          {refresh && <MenuItem id="application-widget-refresh" icon={RetryIcon} label={t("wzzjk9")} disabled={refresh.pending} action={refresh.run} />}
          {report && <MenuItem id="flag-widget" icon={FlagIcon} color="danger" label={t("D4GvHE")} action={report} />}
        </ContextMenu>}
      </div>}
      <div className="up-boardAppText">{["title", "subtitle_1", "subtitle_2", "subtitle_3"].map((key) => {
        const line = top.components[key]?.fields;
        if (!line) return null;
        const label = text(line.label), content = text(line.text);
        if (!label && !content) return null;
        return <div className="up-boardValue" key={key}>
          <Text variant={key === "title" ? "body-lg/medium" : "body-sm/normal"} color={key === "title" ? "text-default" : "text-subtle"} lineClamp={2}>
            {appText(`${label ? `${label}: ` : ""}${content || "–"}`)}
          </Text>{image(line.icon)}
        </div>;
      })}</div>
      {image(artwork, hero ? "up-boardHero" : "up-boardContained")}
    </div>
    <AppBottom surface={bottom} fields={fields} />
    {footer}
  </>;
}

function GameApplication(props: AppProps & { application: ApplicationRecord; gameId: string }) {
  const game = useGameRecord(props.gameId);
  const viewer = useCurrentUser();
  return game && viewer && !gameIsRestricted(game, viewer.nsfw_allowed) ? <AppSurface {...props} game={game} /> : null;
}

export function BoardApplication(props: AppProps) {
  const application = useApplications(() => getApplication(props.applicationId));
  if (!application) return null;
  const gameId = canonicalGameId(application);
  return gameId ? <GameApplication key={application.id} application={application} gameId={gameId} {...props} />
    : <AppSurface key={application.id} application={application} {...props} />;
}
