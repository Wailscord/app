import { Browser } from "@wailsio/runtime";
import { useLayoutEffect, type RefObject } from "react";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { isMock } from "@/platform/native";
import { getRoute, navigate } from "@/router";
import { conjurePath } from "@/router/projectLinks";
import { defineStore, readJSON, touch, writeJSON } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { canCreateProject, canUseProjects } from "@/stores/projectAccess";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { isCurrentProject } from "./projectIndex";
import { canPinApp, projectGuild, type Project } from "./projectSummary";

export { canUseProjects, canCreateProject, eligibleGuilds } from "@/stores/projectAccess";
export { projectChanged, isCurrentProject, useCurrentProject, useProjects, useProjectGuildOrder, useProjectAccess } from "./projectIndex";
export { canPinApp, projectGuild, type Project } from "./projectSummary";
export { openProjectImport } from "./ProjectImport";

interface Pins { pinned: boolean; apps: readonly string[] }
const empty: Pins = { pinned: false, apps: [] };
const usePins = defineStore(() => ({ v: 0 }));
const key = (account: string) => `wailscord-conjure-pins:${account}`;
let cache: { account: string; value: Pins } | undefined;

function pins(account: string | null) {
  if (!account) return empty;
  if (cache?.account === account) return cache.value;
  const stored = readJSON<Partial<Pins> | null>(key(account), null);
  const value = { pinned: stored?.pinned === true, apps: Array.isArray(stored?.apps) ? [...new Set<string>(stored.apps.filter(snowflake))] : [] };
  cache = { account, value };
  return value;
}

function save(account: string, value: Pins) {
  writeJSON(key(account), value);
  cache = { account, value };
  touch(usePins);
}

export function useProjectPins() {
  const account = useUserStore(s => s.currentUserId);
  return usePins(() => pins(account));
}

export function useConjurePinned() { return useProjectPins().pinned; }
export function useAppPinned(id: string) { return useProjectPins().apps.includes(id); }

export function setConjurePinned(pinned: boolean) {
  const account = getCurrentUserId();
  if (!account || !canUseProjects() || pins(account).pinned === pinned) return;
  save(account, { pinned, apps: pins(account).apps });
  if (pinned) showToast(t("UsJ36q"), { kind: "success" });
}

export function setAppPinned(p: Project, pinned: boolean) {
  const account = getCurrentUserId();
  if (!account || !isCurrentProject(p) || pinned && !canPinApp(p)) return;
  const current = pins(account);
  if (current.apps.includes(p.id) === pinned) return;
  save(account, { pinned: current.pinned, apps: pinned ? [...current.apps, p.id] : current.apps.filter(id => id !== p.id) });
  if (pinned) showToast(t("hGbAQf", { name: safeName(p.name) }), { kind: "success" });
}

export function prunePins(rows: readonly Project[]) {
  const account = getCurrentUserId();
  if (!account || !canUseProjects()) return;
  const current = pins(account);
  const apps = current.apps.filter(id => rows.some(p => p.id === id && canPinApp(p) && isCurrentProject(p)));
  if (apps.length !== current.apps.length) save(account, { pinned: current.pinned, apps });
}

export function safeName(name: string) {
  return hideInstantInvites(useStreamerMode.getState()) ? redactInvites(name) : name;
}

export function projectPath(p: Project, pinned = false) {
  return conjurePath({ guildId: projectGuild(p) ?? null, projectId: p.id, pinned: pinned && canPinApp(p) ? true : undefined });
}

export function openProject(p: Project, pinned = false) {
  if (isCurrentProject(p)) navigate(projectPath(p, pinned));
}

let promptTarget: { guildId: string | null } | undefined;
const useFocus = defineStore(() => ({ v: 0 }));

export function openProjectHome(guildId?: string, focusPrompt = false) {
  if (!canUseProjects(guildId)) return;
  const target = { guildId: guildId ?? null };
  promptTarget = focusPrompt && canCreateProject(guildId) ? target : undefined;
  navigate(conjurePath(target));
  if (promptTarget) touch(useFocus);
}

export function usePromptFocus(ref: RefObject<HTMLTextAreaElement | null>) {
  const revision = useFocus(s => s.v);
  useLayoutEffect(() => {
    const route = getRoute();
    if (route.name === "conjure" && !route.projectId && promptTarget?.guildId === route.guildId && ref.current) {
      promptTarget = undefined;
      ref.current.focus();
    }
  }, [ref, revision]);
}

on(["LOGOUT", "READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => { cache = promptTarget = undefined; });

export async function openDiscordProject(p?: Project, guildId?: string, pinned = false) {
  if (p ? !isCurrentProject(p) : !canCreateProject(guildId)) throw new DOMException("Project access changed", "AbortError");
  const path = p ? projectPath(p, pinned) : conjurePath({ guildId: guildId ?? null });
  if (!isMock) await Browser.OpenURL(`https://discord.com${path}`);
}

const useAuthority = defineStore(() => ({ v: 0 }));
on("AUTH_SESSION_CHANGE", () => touch(useAuthority));
export function useProjectSessionKey() {
  const account = useUserStore(s => s.currentUserId);
  const generation = useLurkingStore(s => s.generation);
  return `${account}:${generation}:${useAuthority(s => s.v)}`;
}
