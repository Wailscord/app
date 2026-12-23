import { useLayoutEffect, useRef } from "react";
import type { ApplicationRecord } from "@/discord/games";
import { snowflake } from "@/utils/snowflake";
import { api, DiscordAPIError, requestInSession } from "./actions/messages";
import { getApplication } from "./applications";
import { afterBatch, defineStore, readJSON, touch, writeJSON } from "./core";
import { on } from "./dispatcher";
import { currentDeveloperShelf, type DeveloperShelf } from "./developerShelf";
import { useLurkingStore } from "./lurking";
import { getCurrentUserId, useUserStore } from "./user";

export interface TestModeBranch { id: string; name: string; created_at: string }

let authorizationGeneration = 0;
const initial = () => ({
  v: 0, authorizationGeneration,
  applicationId: null as string | null,
  originURL: null as string | null,
  application: undefined as ApplicationRecord | undefined,
  branches: [] as TestModeBranch[],
  branchesLoading: false,
  branchesError: null as string | null,
  authorizing: new Set<string>(),
  error: null as string | null,
});
export const useApplicationTestMode = defineStore(initial);

interface Session {
  epoch: number;
  account: string;
  auth: object | null;
  gatewayGeneration: number;
  gatewaySession: string;
}
interface Authorization { applicationId: string; session: Session }
interface Choice { applicationId: string; originURL: string | null }

const choiceKey = (account: string) => `TestModeStore:${account}`;
const pending = new Map<string, Authorization>();
let epoch = 0;
let restoredEpoch = -1;
let latestAuthorization: Authorization | undefined;
let activeAuthorization: Authorization | undefined;

function session(): Session | undefined {
  const account = getCurrentUserId(), gateway = useLurkingStore.getState();
  if (!account || !gateway.connected) return;
  return { epoch, account, auth: useUserStore.getState().authSession, gatewayGeneration: gateway.generation, gatewaySession: gateway.sessionId };
}

function current(started: Session): boolean {
  const user = useUserStore.getState(), gateway = useLurkingStore.getState();
  return started.epoch === epoch && started.account === user.currentUserId && started.auth === user.authSession &&
    gateway.connected && started.gatewayGeneration === gateway.generation && started.gatewaySession === gateway.sessionId;
}

function retire(): void {
  epoch++;
  authorizationGeneration++;
  pending.clear();
  latestAuthorization = activeAuthorization = undefined;
  useApplicationTestMode.setState({ ...initial(), v: useApplicationTestMode.getState().v + 1 });
}

function saveChoice(account: string, choice: Choice | null): void {
  try {
    if (choice) writeJSON(choiceKey(account), choice);
    else globalThis.localStorage?.removeItem(choiceKey(account));
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    console.warn("[testMode] could not save the selected application", error);
  }
}

function restoreChoice(): void {
  const started = session();
  if (!started || restoredEpoch === epoch || latestAuthorization || activeAuthorization) return;
  restoredEpoch = epoch;
  let saved: unknown;
  try { saved = readJSON<unknown>(choiceKey(started.account), null); }
  catch (error) { console.warn("[testMode] could not read the selected application", error); return; }
  if (typeof saved !== "object" || saved == null || !("applicationId" in saved) || !snowflake(saved.applicationId) ||
      !("originURL" in saved) || saved.originURL !== null && typeof saved.originURL !== "string") return;
  void authorize(saved.applicationId, saved.originURL ?? undefined, false);
}

function sessionChanged(): void {
  retire();
  afterBatch(restoreChoice);
}

on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_OPEN", "CONNECTION_CLOSED"], sessionChanged);
on("LOGOUT", () => {
  const account = getCurrentUserId();
  if (account) saveChoice(account, null);
  retire();
});
useUserStore.subscribe((next, previous) => {
  if (next.currentUserId !== previous.currentUserId || next.authSession !== previous.authSession) sessionChanged();
});
useLurkingStore.subscribe((next, previous) => {
  if (next.generation !== previous.generation || next.sessionId !== previous.sessionId || next.connected !== previous.connected) sessionChanged();
});
afterBatch(restoreChoice);

async function testAccess(applicationId: string, signal?: AbortSignal) {
  try {
    const { status } = await requestInSession("GET", `/activities/${applicationId}/test-mode`, undefined, undefined, undefined, signal);
    return status >= 200 && status < 300 ? "allowed" : "failed";
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code !== 40117 &&
      (error.status === 401 || error.status === 403 || error.status === 404)) return "denied";
    return "failed";
  }
}

export function useTestModeAttempt() {
  const attempt = useRef<AbortController>(undefined);
  function cancel() { attempt.current?.abort(); }
  useLayoutEffect(() => cancel, []);
  function begin() {
    cancel();
    attempt.current = new AbortController();
    return attempt.current.signal;
  }
  return { begin, cancel };
}

function validOrigin(value: string | undefined): value is string {
  if (!value || value !== value.trim()) return false;
  try {
    const url = new URL(value), host = url.hostname;
    const loopback = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
    return !!host && !url.username && !url.password && (url.protocol === "https:" || url.protocol === "http:" && loopback);
  } catch { return false; }
}

function validBranch(value: unknown): value is TestModeBranch {
  return typeof value === "object" && value != null && "id" in value && snowflake(value.id) &&
    "name" in value && typeof value.name === "string" && "created_at" in value && typeof value.created_at === "string";
}

async function loadBranches(authorization: Authorization): Promise<void> {
  const isActive = () => activeAuthorization === authorization && current(authorization.session);
  if (!isActive()) return;
  try {
    const branches = await api<TestModeBranch[]>("GET", `/applications/${authorization.applicationId}/branches`);
    if (!isActive()) return;
    if (!Array.isArray(branches) || !branches.every(validBranch)) throw new Error("Discord did not return valid application branches.");
    useApplicationTestMode.setState({ branches, branchesLoading: false });
    touch(useApplicationTestMode);
  } catch (error) {
    if (!isActive()) return;
    useApplicationTestMode.setState({ branchesLoading: false, branchesError: error instanceof Error ? error.message : "Could not load application branches." });
    touch(useApplicationTestMode);
  }
}

async function authorize(applicationId: string, originURL: string | undefined, persist: boolean, signal?: AbortSignal, shelf?: DeveloperShelf): Promise<ApplicationRecord | null> {
  if (signal?.aborted) return null;
  const started = session();
  restoredEpoch = epoch;
  if (!started || !snowflake(applicationId)) {
    latestAuthorization = undefined;
    useApplicationTestMode.setState({ error: started ? "Invalid Application ID" : "Sign in to enable Application Test Mode." });
    touch(useApplicationTestMode);
    return null;
  }
  const authorization: Authorization = { applicationId, session: started };
  latestAuthorization = authorization;
  pending.set(applicationId, authorization);
  useApplicationTestMode.getState().authorizing.add(applicationId);
  useApplicationTestMode.setState({ error: null });
  touch(useApplicationTestMode);
  const isLatest = () => !signal?.aborted && latestAuthorization === authorization && current(started) && (!shelf || currentDeveloperShelf(shelf));
  function finish() {
    if (pending.get(applicationId) !== authorization) return;
    pending.delete(applicationId);
    useApplicationTestMode.getState().authorizing.delete(applicationId);
    touch(useApplicationTestMode);
  }
  signal?.addEventListener("abort", finish, { once: true });
  try {
    const access = await testAccess(applicationId, signal);
    if (!isLatest()) return null;
    if (access !== "allowed") {
      if (access === "denied") {
        if (activeAuthorization?.applicationId === applicationId) resetApplicationTestMode();
        else if (!persist) saveChoice(started.account, null);
      }
      useApplicationTestMode.setState({ error: "Do not have access!" });
      touch(useApplicationTestMode);
      return null;
    }
    const cached = shelf ? undefined : getApplication(applicationId);
    const application = cached ?? await api<ApplicationRecord>("GET", `/applications/${applicationId}/public`, undefined, undefined, undefined, signal);
    if (!isLatest()) return null;
    if (application?.id !== applicationId || typeof application.name !== "string") throw new Error("Discord did not return this application.");
    if (shelf) {
      const config = application.embedded_activity_config;
      if (!Array.isArray(application.embedded_surfaces) || !application.embedded_surfaces.includes(0) ||
        !Array.isArray(config?.supported_platforms) || !config.supported_platforms.includes("web") ||
        "application_id" in config && config.application_id !== applicationId) {
        throw new Error("This application no longer supports desktop Activities.");
      }
    }
    const embedded = (application.embedded_surfaces?.length ?? 0) > 0;
    let selectedOrigin: string | null = null;
    if (embedded) {
      if (!validOrigin(originURL)) throw new Error("Invalid Origin URL for embedded application");
      selectedOrigin = originURL;
    }
    const branchesLoading = !embedded && application.primary_sku_id != null;
    activeAuthorization = authorization;
    authorizationGeneration++;
    if (persist) saveChoice(started.account, { applicationId, originURL: selectedOrigin });
    useApplicationTestMode.setState({ authorizationGeneration, applicationId, originURL: selectedOrigin, application, branches: [], branchesLoading, branchesError: null, error: null });
    touch(useApplicationTestMode);
    if (branchesLoading) void loadBranches(authorization);
    return application;
  } catch (error) {
    if (isLatest()) {
      useApplicationTestMode.setState({ error: error instanceof Error ? error.message : "Could not authorize Application Test Mode." });
      touch(useApplicationTestMode);
    }
    return null;
  } finally {
    signal?.removeEventListener("abort", finish);
    finish();
  }
}

export function validActivityOverride(value: string): boolean {
  if (!validOrigin(value)) return false;
  const { origin } = new URL(value);
  return origin !== globalThis.location?.origin && (value === origin || value === origin + "/");
}

export async function authorizeActivityOverride(shelf: DeveloperShelf, applicationId: string, origin: string, signal?: AbortSignal) {
  if (!currentDeveloperShelf(shelf) || !shelf.has(applicationId) || !validActivityOverride(origin)) return null;
  return authorize(applicationId, origin, true, signal, shelf);
}

export function authorizeApplicationTestMode(applicationId: string, originURL?: string, signal?: AbortSignal): Promise<ApplicationRecord | null> {
  return authorize(applicationId, originURL, true, signal);
}

export function resetApplicationTestMode(): void {
  const account = getCurrentUserId();
  retire();
  if (account) saveChoice(account, null);
}

export function resetApplicationTestModeError(): void {
  useApplicationTestMode.setState({ error: null });
  touch(useApplicationTestMode);
}

export function isApplicationInTestMode(applicationId: string): boolean {
  return !!activeAuthorization && activeAuthorization.applicationId === applicationId && current(activeAuthorization.session) &&
    useApplicationTestMode.getState().applicationId === applicationId;
}

export function testModeOrigin(applicationId: string): string | undefined {
  return isApplicationInTestMode(applicationId) ? useApplicationTestMode.getState().originURL ?? undefined : undefined;
}
