import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { AppService, NativeEvents } from "@/platform/native";
import type { GameApplicationState } from "@/platform/types";
import { applicationGrantId, loadApplicationAuthorization, useApplicationAuthorization } from "./applicationAuthorization";
import { connectionApplication, getApplication, useApplications } from "./applications";
import { useLurkingStore } from "./lurking";
import { on } from "./dispatcher";
import { getCurrentUserId, useCurrentUser, useUserStore } from "./user";
import { confirmExternalLink } from "@/views/links/ConfirmExternalLink";
import { isSelfActivity, sameActivity } from "@/discord/embeddedActivities";
import { safeURL } from "@/utils/externalURL";
import { revokeAuthorization } from "./actions/connections";
import { leaveEmbeddedActivity } from "./actions/embeddedActivities";
import { useEmbeddedActivitiesStore } from "./embeddedActivities";

export interface GameApplicationCommands {
  fetched: boolean;
  hasAlreadyLinked: boolean;
  canStartAuthorization: boolean;
  authorizationResolved: boolean;
  isLaunchable: boolean;
  isConnected: boolean;
  canAuthorizeRPC?: boolean;
  connectionEntrypointUrl?: string;
  chosenFlow: "rpc" | "web" | null;
  rpcDisabled: boolean;
  webDisabled: boolean;
  refresh(): Promise<void>;
  startAuthorization(guard?: { signal: AbortSignal; assertCurrent?(): void }): Promise<"web" | "rpc">;
  unlinkAuthorization(signal: AbortSignal): Promise<void>;
  launchGame(): Promise<void>;
}

interface GameScope { account: string; session: string; generation: number; auth: object | null }
const useGames = create(() => ({ revision: 0 }));
const states = new Map<string, GameApplicationState | null>();
const requests = new Map<string, Promise<void>>();
const disabledFlows = new Set<string>();
const changed = () => useGames.setState((state) => ({ revision: state.revision + 1 }));
on(["READY", "LOGOUT", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], () => { states.clear(); requests.clear(); changed(); });
on<{ flows: string[] }>("ACCOUNT_LINK_DEVTOOLS_SET_GLOBALLY_DISBLED_FLOWS", (update) => {
  disabledFlows.clear();
  for (const flow of update.flows) disabledFlows.add(flow);
  changed();
});

function requireScope(scope: GameScope): void {
  const current = useLurkingStore.getState();
  if (!scope.account || !scope.session || !current.connected || getCurrentUserId() !== scope.account || useUserStore.getState().authSession !== scope.auth ||
    current.sessionId !== scope.session || current.generation !== scope.generation) {
    throw new DOMException("The Discord session changed", "AbortError");
  }
}

function publicEntrypoint(raw: string): boolean {
  const url = safeURL(raw);
  if (!url || url.protocol !== "https:" || url.username || url.password) return false;
  const hasCredentials = (params: URLSearchParams) => {
    for (const key of params.keys()) {
      if (/^(?:(?:access_|id_|refresh_)?token|client_secret)$/i.test(key)) return true;
    }
    return false;
  };
  return !(url.search && hasCredentials(url.searchParams)) && !(url.hash && hasCredentials(new URLSearchParams(url.hash.slice(1))));
}

async function loadGame(applicationId: string, scope: GameScope): Promise<void> {
  const existing = requests.get(applicationId);
  if (existing) return existing;
  const request = (async () => {
    requireScope(scope);
    const [state] = await Promise.all([
      AppService.gameApplication(scope.account, scope.session, applicationId),
      loadApplicationAuthorization(applicationId),
    ]);
    requireScope(scope);
    if (state.applicationId !== applicationId || typeof state.canAuthorizeRPC !== "boolean" || typeof state.isConnected !== "boolean") {
      throw new Error("The native game application does not match.");
    }
    if (state.connectionEntrypointUrl && !publicEntrypoint(state.connectionEntrypointUrl)) throw new Error("Unsupported game authorization link.");
    states.set(applicationId, state); changed();
  })().catch((error) => {
    requireScope(scope);
    states.set(applicationId, null); changed();
    throw error;
  }).finally(() => { if (requests.get(applicationId) === request) requests.delete(applicationId); });
  requests.set(applicationId, request);
  return request;
}

function accountLink(applicationId: string) {
  const state = states.get(applicationId), metadata = getApplication(applicationId);
  const connection = metadata && connectionApplication(metadata);
  if (!state || !connection || !state.connectionApplicationId || state.connectionApplicationId !== connection.id) return;
  const parent = connection.parent_id ?? connection.id;
  const grant = applicationGrantId(applicationId, parent);
  const flow = !disabledFlows.has("rpc") && state.canAuthorizeRPC ? "rpc" as const :
    !disabledFlows.has("web") && state.connectionEntrypointUrl ? "web" as const : null;
  return { state, parent, grant, flow };
}

async function confirmGameLink(scope: GameScope, target: string, signal?: AbortSignal) {
  const controller = new AbortController();
  const active = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
  const cancelIfStale = () => { try { requireScope(scope); } catch { controller.abort(); } };
  const unsubscribe = useLurkingStore.subscribe(cancelIfStale);
  const unsubscribeUser = useUserStore.subscribe(cancelIfStale);
  try {
    if (!await confirmExternalLink(new URL(target), scope.account, active)) {
      throw new DOMException("Game authorization canceled", "AbortError");
    }
    active.throwIfAborted();
  } finally { unsubscribe(); unsubscribeUser(); controller.abort(); }
}

function selfActivity(applicationId: string, scope: GameScope) {
  for (const activity of useEmbeddedActivitiesStore.getState().connected.values()) {
    if (activity.accountId === scope.account && activity.sessionId === scope.session && activity.application.id === applicationId &&
      activity.instance.application_id === applicationId && isSelfActivity(activity.instance, scope.account, scope.session)) return activity;
  }
}

function useGameScope(applicationId: string): GameScope {
  const account = useCurrentUser()?.id ?? "";
  const auth = useUserStore((state) => state.authSession);
  const session = useLurkingStore((state) => state.sessionId);
  const generation = useLurkingStore((state) => state.generation);
  const scope = useMemo(() => ({ account, session, generation, auth }), [account, session, generation, auth]);
  useEffect(() => {
    if (!account || !session) return;
    const refresh = () => { void loadGame(applicationId, scope).catch(() => undefined); };
    refresh();
    const off = NativeEvents.onGameApplications(refresh);
    window.addEventListener("focus", refresh);
    return () => { off(); window.removeEventListener("focus", refresh); };
  }, [applicationId, scope]);
  return scope;
}

export function useGameApplicationCommands(applicationId: string): GameApplicationCommands {
  useGames((state) => state.revision);
  useApplications((state) => state.revision);
  useApplicationAuthorization(applicationId);
  const scope = useGameScope(applicationId);
  const state = states.get(applicationId), reviewed = accountLink(applicationId);
  const fetched = reviewed?.grant !== undefined;
  function checkReview() {
    requireScope(scope);
    const current = accountLink(applicationId);
    if (!reviewed || reviewed.grant === undefined || !current || current.grant !== reviewed.grant || current.parent !== reviewed.parent ||
      current.state.connectionApplicationId !== reviewed.state.connectionApplicationId) {
      throw new DOMException("The game authorization changed", "AbortError");
    }
    return current;
  }
  return {
    fetched,
    hasAlreadyLinked: reviewed?.grant != null,
    authorizationResolved: state !== undefined,
    canStartAuthorization: fetched && reviewed?.flow != null,
    chosenFlow: reviewed?.flow ?? null,
    canAuthorizeRPC: reviewed?.state.canAuthorizeRPC,
    connectionEntrypointUrl: reviewed?.state.connectionEntrypointUrl,
    rpcDisabled: disabledFlows.has("rpc"),
    webDisabled: disabledFlows.has("web"),
    isLaunchable: state?.isLaunchable ?? false,
    isConnected: state?.isConnected ?? false,
    refresh: () => loadGame(applicationId, scope),
    async startAuthorization(guard) {
      const flow = reviewed?.flow;
      const target = flow === "web" ? reviewed?.state.connectionEntrypointUrl : reviewed?.state.connectionApplicationId;
      if (!flow || !target) throw new Error("Game authorization is unavailable.");
      function check() {
        guard?.signal.throwIfAborted();
        guard?.assertCurrent?.();
        const current = checkReview();
        if (current.flow !== flow || (flow === "web" && current.state.connectionEntrypointUrl !== target)) {
          throw new DOMException("The game authorization flow changed", "AbortError");
        }
      }
      check();
      await loadGame(applicationId, scope);
      check();
      if (flow === "web") {
        await confirmGameLink(scope, target, guard?.signal);
        check();
      }
      const dispatched = await AppService.startGameAuthorization(scope.account, scope.session, applicationId, flow, target);
      requireScope(scope);
      if (dispatched !== flow) throw new Error("The game authorization flow changed.");
      return dispatched;
    },
    async unlinkAuthorization(signal) {
      signal.throwIfAborted();
      const { grant, parent } = checkReview();
      if (!grant) throw new Error("Game authorization is unavailable.");
      const activity = selfActivity(applicationId, scope);
      await loadGame(applicationId, scope);
      signal.throwIfAborted();
      checkReview();
      await revokeAuthorization({ id: grant, application: { id: parent } });
      requireScope(scope);
      if (!activity || signal.aborted || applicationGrantId(applicationId, parent) !== null) return;
      const current = selfActivity(applicationId, scope);
      if (current && sameActivity(current.instance, activity.instance) && current.instance.launch_id === activity.instance.launch_id) {
        await leaveEmbeddedActivity(current);
      }
    },
    async launchGame() {
      requireScope(scope);
      await AppService.launchGame(scope.account, scope.session, applicationId);
      requireScope(scope);
    },
  };
}

