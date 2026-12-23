import { useEffect } from "react";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { snowflake } from "@/utils/snowflake";
import { api } from "./actions/messages";
import { cacheJSON, defineStore, readJSON } from "./core";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { getCurrentUserId, useUserStore } from "./user";
import { isDeveloperMode, useUserSetting, useUserSettingsStore } from "./userSettings";

interface Card extends DirectoryApplication { cover_id?: string }
export type DeveloperShelf = ReadonlyMap<string, Card>;
const initial = () => ({ v: 0, shelf: undefined as DeveloperShelf | undefined, failed: false });
const useShelfStore = defineStore(initial);
let pending: Promise<DeveloperShelf | undefined> | undefined;

function retire() {
  pending = undefined;
  useShelfStore.setState({ ...initial(), v: useShelfStore.getState().v + 1 });
}
on("LOGOUT", retire);
useLurkingStore.subscribe((next, prev) => {
  if (next.generation !== prev.generation || next.sessionId !== prev.sessionId || next.connected !== prev.connected) retire();
});
useUserStore.subscribe((next, prev) => {
  if (next.currentUserId !== prev.currentUserId || next.authSession !== prev.authSession) retire();
});
useUserSettingsStore.subscribe((next, prev) => {
  if (next.settings === prev.settings || isDeveloperMode()) return;
  const { shelf, failed } = useShelfStore.getState();
  if (pending || shelf || failed) retire();
});

const usageKey = (account: string) => `DeveloperActivityShelfStore:${account}`;
function lastUsed(account: string): string[] {
  try {
    const ids = readJSON<unknown>(usageKey(account), []);
    return Array.isArray(ids) ? ids.filter(snowflake) : [];
  } catch { return []; }
}

function active() {
  return isDeveloperMode() && useUserStore.getState().authSession != null && useLurkingStore.getState().connected;
}

export function currentDeveloperShelf(shelf: DeveloperShelf): boolean {
  return useShelfStore.getState().shelf === shelf && active();
}

export function loadDeveloperShelf(): Promise<DeveloperShelf | undefined> {
  const account = getCurrentUserId();
  if (!account || !active()) return Promise.resolve(undefined);
  if (pending) return pending;
  const { shelf } = useShelfStore.getState();
  if (shelf) return Promise.resolve(shelf);
  const request: Promise<DeveloperShelf | undefined> = api<Card[]>("GET", "/applications-with-assets", undefined, { with_team_applications: ["true"] }).then((rows) => {
    if (pending !== request || !active() || account !== getCurrentUserId()) return;
    if (!Array.isArray(rows)) throw new Error("Invalid developer shelf");
    const ids = lastUsed(account);
    const apps = new Map<string, Card>();
    for (const app of rows) {
      if (!snowflake(app?.id) || typeof app.name !== "string" || !app.name || !app.embedded_surfaces?.includes(0)) continue;
      if (app.icon && !/^[a-zA-Z0-9_-]+$/.test(app.icon)) continue;
      const config = app.embedded_activity_config;
      if (config && "application_id" in config && config.application_id !== app.id) continue;
      if (config?.supported_platforms != null && (!Array.isArray(config.supported_platforms) || !config.supported_platforms.includes("web"))) continue;
      apps.set(app.id, app);
    }
    const ordered = ids.length ? new Map<string, Card>() : apps;
    if (ids.length) {
      for (const id of ids) {
        const app = apps.get(id);
        if (app) ordered.set(id, app);
      }
      for (const [id, app] of apps) ordered.set(id, app);
    }
    useShelfStore.setState({ shelf: ordered, failed: false });
    return ordered;
  }).catch(() => {
    if (pending === request) useShelfStore.setState({ failed: true });
    return undefined;
  }).finally(() => { if (pending === request) pending = undefined; });
  pending = request;
  return request;
}

export const useDeveloperShelfFailed = () => useShelfStore((state) => state.failed);

export function useDeveloperShelf(home: boolean) {
  const enabled = useUserSetting(isDeveloperMode);
  const connected = useLurkingStore((s) => s.connected);
  const owner = useUserStore((s) => s.authSession);
  const state = useShelfStore();
  useEffect(() => {
    if (home && enabled && connected && owner) void loadDeveloperShelf();
  }, [home, enabled, connected, owner, state.v]);
  return state;
}

export function markDeveloperActivityUsed(id: string) {
  const { shelf } = useShelfStore.getState();
  const app = shelf?.get(id), account = getCurrentUserId();
  if (!app || !shelf || !account || !currentDeveloperShelf(shelf)) return;
  const ordered = new Map([[id, app]]);
  for (const [key, row] of shelf) ordered.set(key, row);
  useShelfStore.setState({ shelf: ordered });
  const ids = lastUsed(account).filter((key) => key !== id && shelf.has(key));
  cacheJSON(usageKey(account), [id, ...ids]);
}
