import { useEffect } from "react";
import { entitled, isLibraryEntry, libraryKey, LibraryFlag, registeredMaster, type LibraryEntry, type LibraryPreference, canSeeRunningGame } from "@/discord/library";
import type { CurrentUser } from "@/discord/types";
import { t } from "@/i18n";
import { AppService, NativeEvents } from "@/platform/native";
import { snowflake } from "@/utils/snowflake";
import { useStreamerMode } from "@/views/settings/streamerMode";
import type { GiftDetails } from "./actions/giftRedemption";
import { api } from "./actions/messages";
import { COLLECTIBLES_APPLICATION_ID } from "./actions/shop";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { isApplicationInTestMode, useApplicationTestMode, type TestModeBranch } from "./testMode";
import { getCurrentUser, getCurrentUserId, useUserStore } from "./user";

const path = "/users/@me/library";
let generation = 0;
const initial = () => ({
  generation: ++generation,
  v: 0, entries: new Map<string, LibraryEntry>(), canonicalEntries: new Map<string, LibraryEntry>(),
  testEntries: new Map<string, LibraryEntry>(),
  pending: new Map<string, LibraryEntry | undefined>(),
  loaded: false, failed: false, confirmedHide: false, filter: "",
  launchers: {} as Record<string, "running" | "registered">,
});
export const useLibraryStore = defineStore(initial);
export const useHasLibrary = () => useLibraryStore((state) => state.entries.size !== 0);
let catalogRequest: Promise<void> | undefined;
let queuedRefresh: Promise<void> | undefined;
const catalogWrites = new Map<string, number | "gateway">();
let testApplication: LibraryEntry["application"] | undefined;
let testBranches: readonly TestModeBranch[] | undefined;
let testSession: Map<string, LibraryEntry> | undefined;

function syncTestLibrary(): void {
  const mode = useApplicationTestMode.getState(), state = useLibraryStore.getState();
  const application = mode.applicationId && mode.application?.id === mode.applicationId &&
    !mode.application.embedded_surfaces?.length &&
    !mode.branchesLoading && !mode.branchesError && isApplicationInTestMode(mode.applicationId) ? mode.application : undefined;
  const branches = application ? mode.branches : undefined;
  if (testSession === state.entries && testApplication === application && testBranches === branches) return;
  testSession = state.entries;
  testApplication = application;
  testBranches = branches;
  for (const [key, row] of state.testEntries) {
    if (state.entries.get(key) === row) state.entries.delete(key);
  }
  const testEntries = new Map<string, LibraryEntry>();
  if (application && branches && snowflake(application.primary_sku_id)) {
    for (const branch of branches) {
      const key = `${application.id}:${branch.id}`, previous = state.testEntries.get(key);
      const row: LibraryEntry = {
        application, branch_id: branch.id, branch, created_at: branch.created_at,
        flags: previous?.application === application ? previous.flags : 0,
        sku: { id: application.primary_sku_id, premium: false }, entitlements: [], isTestMode: true,
      };
      testEntries.set(key, row);
      if (!state.canonicalEntries.has(key)) state.entries.set(key, row);
    }
  }
  useLibraryStore.setState({ testEntries });
  touch(useLibraryStore);
}
useApplicationTestMode.subscribe(syncTestLibrary);
syncTestLibrary();

useStreamerMode.subscribe((next, prev) => {
  if (next.enabled && !prev.enabled && useLibraryStore.getState().filter) useLibraryStore.setState({ filter: "" });
});

on(["READY", "LOGOUT", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], () => {
  catalogRequest = queuedRefresh = undefined;
  testSession = undefined;
  testApplication = undefined;
  testBranches = undefined;
  catalogWrites.clear();
  useLibraryStore.setState(initial());
});

on<LibraryEntry>("LIBRARY_APPLICATION_UPDATE", (entry) => {
  if (!getCurrentUserId() || !useLurkingStore.getState().connected || !isLibraryEntry(entry)) return;
  const state = useLibraryStore.getState(), key = libraryKey(entry);
  if (catalogRequest) catalogWrites.set(key, "gateway");
  if (state.pending.has(key)) state.pending.set(key, undefined);
  state.canonicalEntries.set(key, entry);
  state.entries.set(key, entry);
  touch(useLibraryStore);
});

function withPreferences(row: LibraryEntry, saved: LibraryEntry, mask: number): LibraryEntry {
  const flags = ((row.flags & ~mask) | (saved.flags & mask)) >>> 0;
  return flags === row.flags ? row : { ...row, flags };
}

export function loadLibrary(refresh = false): Promise<void> {
  if (catalogRequest) {
    if (!refresh) return catalogRequest;
    if (!queuedRefresh) {
      const queued = catalogRequest.then(() => {
        if (queuedRefresh !== queued) return;
        queuedRefresh = undefined;
        return loadLibrary(true);
      });
      queuedRefresh = queued;
    }
    return queuedRefresh;
  }
  const { entries, canonicalEntries, loaded, pending } = useLibraryStore.getState();
  if (loaded && !refresh || !getCurrentUserId() || !useLurkingStore.getState().connected) return Promise.resolve();
  if (!loaded) useLibraryStore.setState({ failed: false });
  const country = useUserStore.getState().countryCode;
  const request = api<LibraryEntry[]>("GET", path, undefined, country ? { country_code: [country] } : undefined).then((rows) => {
    if (entries !== useLibraryStore.getState().entries) return;
    if (!Array.isArray(rows) || !rows.every(isLibraryEntry)) throw new Error(t("+XstB0"));
    const snapshot = new Map<string, LibraryEntry>();
    for (const row of rows) {
      const key = libraryKey(row);
      if (snapshot.has(key)) throw new Error(t("+XstB0"));
      snapshot.set(key, row);
    }
    const { testEntries } = useLibraryStore.getState();
    for (const key of canonicalEntries.keys()) {
      if (catalogWrites.get(key) === "gateway" || snapshot.has(key)) continue;
      canonicalEntries.delete(key);
      if (pending.has(key)) pending.set(key, undefined);
      const test = testEntries.get(key);
      if (test) entries.set(key, test);
      else entries.delete(key);
    }
    for (const [key, row] of snapshot) {
      const mask = catalogWrites.get(key);
      if (mask === "gateway") continue;
      const previous = canonicalEntries.get(key);
      const current = mask && previous?.sku.id === row.sku.id ? withPreferences(row, previous, mask) : row;
      const edit = pending.get(key);
      if (edit) pending.set(key, edit.sku.id === current.sku.id ? current : undefined);
      canonicalEntries.set(key, current);
      entries.set(key, current);
    }
    useLibraryStore.setState({ loaded: true, failed: false, launchers: {} });
    touch(useLibraryStore);
  }).catch(() => {
    if (!loaded && entries === useLibraryStore.getState().entries) useLibraryStore.setState({ failed: true });
  }).finally(() => {
    if (catalogRequest === request) {
      catalogWrites.clear();
      catalogRequest = undefined;
    }
  });
  catalogRequest = request;
  return request;
}

export function useLibraryConnection(): void {
  const user = useUserStore((state) => state.currentUserId);
  const connected = useLurkingStore((state) => state.connected);
  const catalog = useLibraryStore((state) => state.generation);
  useEffect(() => { if (user && connected) void loadLibrary(); }, [user, connected, catalog]);
}

export function useLibraryLaunchers(enabled: boolean, nextGrant: number): void {
  const user = useUserStore((s) => s.currentUserId == null ? undefined : s.users.get(s.currentUserId));
  const account = user?.id;
  const session = useLurkingStore((s) => s.sessionId);
  const entries = useLibraryStore((s) => s.entries);
  const revision = useLibraryStore((s) => s.v);
  useEffect(() => {
    if (!enabled || !account || !session) return;
    let version = 0;
    const refresh = async () => {
      const current = ++version;
      const launchers = await AppService.libraryLaunchers(account, session).catch(() => ({}));
      if (current === version && entries === useLibraryStore.getState().entries && Date.now() < nextGrant) {
        useLibraryStore.setState({ launchers });
      }
    };
    void refresh();
    const off = NativeEvents.onGameApplications(refresh);
    window.addEventListener("focus", refresh);
    return () => { version++; off(); window.removeEventListener("focus", refresh); };
  }, [enabled, account, session, entries, revision, user?.perks, user?.premium_type, nextGrant]);
}

export function libraryLauncher(entry: LibraryEntry, launchers: Record<string, "running" | "registered">) {
  const launcher = launchers[entry.application.id];
  if (!launcher || (entry.flags & LibraryFlag.Private) && useStreamerMode.getState().enabled) return;
  const user = getCurrentUser();
  if (!user || useLibraryStore.getState().entries.get(libraryKey(entry)) !== entry) return;
  if (launcher === "running" ? canSeeRunningGame(entry, user, Date.now()) : registeredMaster(entry, user, Date.now())) return launcher;
}

export async function playLibraryGame(entry: LibraryEntry): Promise<void> {
  const { entries, pending, launchers } = useLibraryStore.getState(), user = getCurrentUser();
  const { connected, sessionId } = useLurkingStore.getState();
  const key = libraryKey(entry);
  if (!connected || !sessionId || !user || entries.get(key) !== entry || pending.has(key) ||
    libraryLauncher(entry, launchers) !== "registered") throw new Error(t("YZEBdj"));
  pending.set(key, undefined);
  useLibraryStore.setState({ pending });
  try {
    await AppService.launchGame(user.id, sessionId, entry.application.id, entry.sku.id);
  } catch (error) {
    if (entries === useLibraryStore.getState().entries) throw error;
  } finally {
    if (entries === useLibraryStore.getState().entries) {
      pending.delete(key);
      useLibraryStore.setState({ pending });
    }
  }
}

export async function toggleLibraryFlag(entry: LibraryEntry, flag: LibraryPreference): Promise<void> {
  const { entries, canonicalEntries, testEntries, pending } = useLibraryStore.getState(), user = getCurrentUser();
  const key = libraryKey(entry);
  if (!user || entries.get(key) !== entry || pending.has(key) ||
    (entry.flags & LibraryFlag.Private) && useStreamerMode.getState().enabled ||
    (entry.isTestMode ? testEntries.get(key) !== entry || !isApplicationInTestMode(entry.application.id) : !entitled(entry, user, Date.now()))) throw new Error(t("+XstB0"));
  const flags = (entry.flags ^ flag) >>> 0;
  if (entry.isTestMode) {
    const updated = { ...entry, flags };
    testEntries.set(key, updated);
    entries.set(key, updated);
    if (flag === LibraryFlag.Hidden && (flags & flag)) useLibraryStore.setState({ confirmedHide: true });
    touch(useLibraryStore);
    return;
  }
  pending.set(key, entry);
  useLibraryStore.setState({ pending });
  try {
    const result = await api<LibraryEntry>("PATCH", `${path}/${entry.application.id}/${entry.branch_id}`, { flags });
    if (!isLibraryEntry(result) || libraryKey(result) !== key || result.sku.id !== entry.sku.id ||
      entries !== useLibraryStore.getState().entries) throw new Error(t("+XstB0"));
    const current = pending.get(key);
    if (current) {
      const mask = catalogWrites.get(key);
      if (catalogRequest && mask !== "gateway") catalogWrites.set(key, (mask ?? 0) | flag);
      const updated = current === entry ? result : withPreferences(current, result, flag);
      canonicalEntries.set(key, updated);
      entries.set(key, updated);
    }
    const saved = canonicalEntries.get(key);
    if (flag === LibraryFlag.Hidden && saved?.sku.id === entry.sku.id && (saved.flags & flag)) useLibraryStore.setState({ confirmedHide: true });
  } catch (error) {
    if (entries !== useLibraryStore.getState().entries) throw new DOMException("The Discord session changed", "AbortError");
    throw error;
  } finally {
    if (entries === useLibraryStore.getState().entries) {
      pending.delete(key);
      touch(useLibraryStore);
    }
  }
}

export function hiddenInLibrary(gift: GiftDetails) {
  const { entries } = useLibraryStore.getState();
  return (gift.branches?.length ? gift.branches : [gift.applicationId]).some((branch) => !!((entries.get(`${gift.applicationId}:${branch}`)?.flags ?? 0) & LibraryFlag.Hidden));
}

export function giftInLibrary(gift: GiftDetails, me: CurrentUser) {
  if (gift.plan || gift.gameItem || gift.applicationId === COLLECTIBLES_APPLICATION_ID) return false;
  const { entries } = useLibraryStore.getState();
  const owns = (branch: string) => {
    const row = entries.get(`${gift.applicationId}:${branch}`);
    return !!row && !row.isTestMode && row.sku.id === gift.skuId && entitled(row, me, Date.now());
  };
  return gift.branches?.length ? gift.branches.some(owns) : owns(gift.applicationId);
}
