import { useLayoutEffect, useMemo, useState } from "react";
import type { ApplicationRecord } from "@/discord/games";
import { publicApplications } from "@/stores/actions/guildIntegrations";
import { DiscordAPIError } from "@/stores/actions/messages";
import { updateUserSettings } from "@/stores/actions/misc";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { isApplicationRestricted, useApplications } from "@/stores/applications";
import { onDispatch } from "@/stores/dispatcher";
import { getGuilds } from "@/stores/guild";
import { canUseServerWidget, observeProjectAccess } from "@/stores/projectAccess";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { setting } from "@/stores/userSettings";
import { snowflake } from "@/utils/snowflake";
import type { AppChoice } from "./boardChoicesData";
import type { ProfileWidget } from "./contentTypes";
import type { WidgetConfig } from "./ProfileBoardApplication";

interface Project { id: string; guildId: string; applicationId: string; ownerId?: string }
type Published = WidgetConfig & AppChoice["config"];
export interface ServerWidget extends Project {
  app: ApplicationRecord;
  config: Published;
  current: () => boolean;
}
const none: ServerWidget[] = [];

export function installedWidgets(raw: unknown, removed: ReadonlySet<string>) {
  const projects = new Map<string, Project>();
  const ambiguous = new Set<string>();
  if (!Array.isArray(raw)) return projects;
  for (const row of raw) {
    if (row?.install_scope !== "guild" || !Array.isArray(row.supported_surfaces) || !row.supported_surfaces.includes(3)) continue;
    const { id, guild_id: guildId, application_id: applicationId, owner_user_id: ownerId } = row;
    if (!snowflake(id) || removed.has(id) || !snowflake(guildId) || !canUseServerWidget(guildId) || !snowflake(applicationId) || ambiguous.has(applicationId)) continue;
    const previous = projects.get(applicationId);
    if (previous && (previous.id !== id || previous.guildId !== guildId || previous.ownerId !== ownerId)) {
      projects.delete(applicationId);
      ambiguous.add(applicationId);
    } else projects.set(applicationId, { id, guildId, applicationId, ownerId: snowflake(ownerId) ? ownerId : undefined });
  }
  return projects;
}

export function publishedWidget(id: string, rows: unknown): Published | undefined {
  if (!Array.isArray(rows)) return;
  const row = rows.find(item => item?.status === "published" && item.application_id === id);
  const layout = row?.surfaces;
  if (layout?.widget_top?.components && layout.widget_bottom?.components && layout.add_widget_preview) return row;
}

async function configuration(session: PrivatePanelSession, id: string, signal: AbortSignal) {
  const path = `/applications/${id}/widget-configs`;
  const load = () => session.request<unknown>("GET", path);
  try { return publishedWidget(id, await load()); }
  catch (error) {
    if (!(error instanceof DiscordAPIError) || error.status !== 429 || signal.aborted) return;
    const seconds = error.body.retry_after ?? 5;
    if (seconds > 2_147_483) return;
    await new Promise<void>(resolve => {
      const stop = () => { window.clearTimeout(timer); resolve(); };
      const timer = window.setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, seconds * 1000);
      signal.addEventListener("abort", stop, { once: true });
    });
    if (!signal.aborted) return publishedWidget(id, await load().catch(() => undefined));
  }
}

async function discover(signal: AbortSignal, removed: ReadonlySet<string>) {
  const session = privatePanelSession(() => !signal.aborted);
  const rows = await session.request<unknown>("GET", "/conjure/projects", undefined, { installed: ["true"], supported_surfaces: ["3"] });
  const projects = installedWidgets(rows, removed);
  if (!projects.size) return none;
  const apps = await publicApplications(session, [...projects.keys()]);
  const offers: ServerWidget[] = [];
  for (const project of projects.values()) {
    session.assertCurrent();
    const record = apps.get(project.applicationId);
    if (!record || typeof record.name !== "string" || !record.name.trim() ||
      record.conjure_project_id != null && record.conjure_project_id !== project.id) continue;
    const app: ApplicationRecord = { id: record.id, name: record.name, icon: record.icon, content_classification: record.content_classification };
    const current = () => !signal.aborted && canUseServerWidget(project.guildId) && !isApplicationRestricted(app, getCurrentUser()?.nsfw_allowed);
    if (!current()) continue;
    const config = await configuration(session, app.id, signal);
    if (config && current()) offers.push({ ...project, config, app, current });
  }
  return offers;
}

function scope() {
  let key = getCurrentUser()?.nsfw_allowed === true ? "adult" : "restricted";
  for (const guild of getGuilds()) if (canUseServerWidget(guild.id)) key += ":" + guild.id;
  return key.includes(":") ? key : "";
}

export function useServerWidgets(widgets: ProfileWidget[], enabled: boolean) {
  const [offers, setOffers] = useState(none);
  const account = useCurrentUser();
  const revision = useApplications(s => s.revision);
  useLayoutEffect(() => {
    if (!enabled) return;
    const removed = new Set<string>();
    let controller: AbortController | undefined;
    let retry: number | undefined, delay = 30_000;
    function reload() {
      controller?.abort();
      window.clearTimeout(retry);
      setOffers(none);
      if (!scope()) return;
      controller = new AbortController();
      const { signal } = controller;
      queueMicrotask(() => {
        if (signal.aborted) return;
        void discover(signal, removed).then(rows => {
          if (signal.aborted) return;
          delay = 30_000;
          setOffers(rows);
        }, error => {
          if (signal.aborted || !(error instanceof DiscordAPIError) || error.status < 500 && error.status !== 429) return;
          const wait = Math.max(delay, (error.body.retry_after ?? 0) * 1000);
          if (wait <= 2_147_483_647) retry = window.setTimeout(reload, wait);
          delay = Math.min(300_000, delay * 2);
        });
      });
    }
    const stop = observeProjectAccess(scope, reload, () => { removed.clear(); reload(); });
    const unsubscribe = onDispatch(({ t, d }) => {
      if (t === "CONJURING_PROJECT_UPDATE") {
        const event = d as { project_id: string; removed?: boolean };
        if (!snowflake(event?.project_id)) return;
        if (event.removed) removed.add(event.project_id);
        else removed.delete(event.project_id);
        reload();
      } else if (t === "INTEGRATION_DELETE" || t === "GUILD_INTEGRATIONS_UPDATE") {
        const id = (d as { guild_id: string })?.guild_id;
        if (snowflake(id) && canUseServerWidget(id)) reload();
      }
    });
    reload();
    return () => { stop(); unsubscribe(); controller?.abort(); window.clearTimeout(retry); };
  }, [enabled]);
  return useMemo(() => {
    if (!enabled || !offers.length) return none;
    const used = new Set(widgets.flatMap(({ data }) => data.type === "application" ? [data.application_id] : []));
    return offers.filter(offer => !used.has(offer.app.id) && offer.current());
  }, [enabled, offers, widgets, account, revision]);
}

export function serverWidgetDismissed(id: string) {
  return setting("applications", "appSettings", id, "serverWidgetUpsellDismissed") === true;
}

export function dismissServerWidgets(offers: readonly ServerWidget[]) {
  const session = privatePanelSession(() => offers.some(offer => offer.current()));
  return updateUserSettings(() => {
    session.assertCurrent();
    const appSettings = { ...setting("applications", "appSettings") as Record<string, object> | undefined };
    for (const { app, current } of offers) {
      if (current()) appSettings[app.id] = { ...appSettings[app.id], serverWidgetUpsellDismissed: true };
    }
    return { applications: { appSettings } };
  });
}
