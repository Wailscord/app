import { useEffect } from "react";
import { create } from "zustand";
import type { ApplicationRecord } from "@/discord/games";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { requestInSession } from "./actions/messages";
import { getApplication } from "./applications";
import { on } from "./dispatcher";
import { getGuild, useGuild } from "./guild";
import { useLurkingStore } from "./lurking";
import { can, useCan } from "./permission";
import { authorizeApplicationTestMode, isApplicationInTestMode, useApplicationTestMode } from "./testMode";
import { getCurrentUser, useCurrentUser, useUserStore } from "./user";
import { isDeveloperMode, useUserSetting } from "./userSettings";

interface Panel { applicationId: string; guildId?: string; openGameProfile: boolean }
interface ToolsState {
  panel: Panel | null;
  developerIds?: ReadonlySet<string>;
  generation: number;
}
export const useSDKTools = create<ToolsState>(() => ({ panel: null, generation: 0 }));
let loading: Promise<void> | undefined;

function retire() {
  loading = undefined;
  useSDKTools.setState((state) => ({ generation: state.generation + 1, developerIds: undefined, panel: null }));
}

on(["LOGOUT", "READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], retire);
useUserStore.subscribe((next, prev) => {
  if (next.currentUserId !== prev.currentUserId || next.authSession !== prev.authSession) retire();
});
useLurkingStore.subscribe((next, prev) => {
  if (next.generation !== prev.generation || next.sessionId !== prev.sessionId || next.connected !== prev.connected) retire();
});

export function loadDeveloperApplications(): Promise<void> {
  const { generation, developerIds } = useSDKTools.getState();
  if (developerIds || !getCurrentUser() || !useLurkingStore.getState().connected) return Promise.resolve();
  if (loading) return loading;
  loading = requestInSession<{ id: string }[]>("GET", "/applications", undefined, { with_team_applications: ["true"] }).then(({ status, body }) => {
    if (generation !== useSDKTools.getState().generation) return;
    const valid = status === 200 && Array.isArray(body) && body.every((item) => snowflake(item?.id));
    useSDKTools.setState({ developerIds: new Set(valid ? body.map((item) => item.id) : []) });
  }, () => {
    if (generation === useSDKTools.getState().generation) useSDKTools.setState({ developerIds: new Set() });
  }).finally(() => { if (generation === useSDKTools.getState().generation) loading = undefined; });
  return loading;
}

function canTest(applicationId: string): boolean {
  return isApplicationInTestMode(applicationId) || useSDKTools.getState().developerIds?.has(applicationId) === true ||
    ((getCurrentUser()?.flags ?? 0) & 1) !== 0;
}

export function useSDKAccess(applicationId: string | null, guildId?: string, panel = false) {
  const manager = useCan(Permissions.MANAGE_GUILD, useGuild(guildId));
  const developerMode = useUserSetting(isDeveloperMode);
  const generation = useSDKTools((s) => s.generation);
  const developer = useSDKTools((s) => applicationId !== null && s.developerIds?.has(applicationId));
  const staff = ((useCurrentUser()?.flags ?? 0) & 1) !== 0;
  const enabled = useApplicationTestMode(() => applicationId !== null && isApplicationInTestMode(applicationId));
  useEffect(() => {
    if (applicationId && (panel || manager || developerMode)) void loadDeveloperApplications();
  }, [applicationId, manager, developerMode, panel, generation]);
  const test = enabled || staff || developer === true;
  return { enabled, test, visible: test || manager };
}

export function currentSDKApplication(applicationId: string): ApplicationRecord | undefined {
  const { panel } = useSDKTools.getState();
  if (panel?.applicationId !== applicationId || !getCurrentUser() || !useLurkingStore.getState().connected) return;
  if (!canTest(applicationId) && !can(Permissions.MANAGE_GUILD, getGuild(panel.guildId))) return;
  return isApplicationInTestMode(applicationId) ? useApplicationTestMode.getState().application : getApplication(applicationId);
}

export function closeSDKTools(): void { useSDKTools.setState({ panel: null }); }

export function toggleSDKTools(applicationId: string, guildId?: string): void {
  if (useSDKTools.getState().panel?.applicationId === applicationId) return closeSDKTools();
  if (!snowflake(applicationId) || !getCurrentUser() || !useLurkingStore.getState().connected) return;
  if (!canTest(applicationId) && !can(Permissions.MANAGE_GUILD, getGuild(guildId))) return;
  useSDKTools.setState({ panel: { applicationId, guildId, openGameProfile: false } });
}

export async function authorizeSDKTestMode(applicationId: string) {
  const { generation, panel } = useSDKTools.getState();
  const attempt = new AbortController();
  const stop = useSDKTools.subscribe((next) => {
    if (next.generation !== generation || next.panel !== panel) attempt.abort();
  });
  try {
    return await authorizeApplicationTestMode(applicationId, undefined, attempt.signal);
  } finally { stop(); }
}

export async function activateSDKTools(applicationId: string, openGameProfile: boolean): Promise<void> {
  const { generation, panel } = useSDKTools.getState();
  const app = await authorizeSDKTestMode(applicationId);
  const current = useSDKTools.getState();
  if (!app || current.generation !== generation || current.panel !== panel || !isApplicationInTestMode(applicationId)) return;
  useSDKTools.setState({ panel: { applicationId, openGameProfile } });
}
