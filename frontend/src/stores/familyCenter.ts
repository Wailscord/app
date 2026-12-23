import { ChannelType, type Channel, type User } from "@/discord/types";
import { channelPath, navigate } from "@/router";
import { getLocale } from "@/i18n";
import type { ShopProduct } from "./actions/shop";
import { familyInvoiceItem, mergeFamilyActivity } from "@/views/familyCenter/activityData";
import { getUserExperimentBucket, useExperimentStore } from "./experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { getChannel, getPrivateChannels } from "./channel";
import { closeSettings } from "@/views/settings/store";
import { api } from "./actions/messages";
import { updateUserSettings } from "./actions/misc";
import { setting } from "./userSettings";
import { privatePanelSession } from "./actions/privatePanelSession";
import { defineStore, readJSON, writeJSON } from "./core";
import { emit, on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { getCurrentUser, getCurrentUserId, getUser, recordFamilyLinks, useUserStore } from "./user";
import { decodeFamilySettings, encodeFamilySettings } from "@/views/familyCenter/proto";
import {
  LinkStatus, LinkType, type ActivityType, type FamilyActivity, type FamilyActivityResponse,
  type FamilyAgeGroup, type FamilyConsents, type FamilyControlledSettings,
  type FamilyInitialResponse, type FamilyLink, type FamilyLinkedResponse, type FamilyPrerequisites,
  type FamilySchedule, type FamilyScheduleRule, type FamilySettingsResponse, type FamilyTab,
} from "@/views/familyCenter/types";
import { requiresDMVerification } from "./dataRestrictions";

export interface FamilyInvite {
  url: string;
  expiresAt: number;
}

export interface FamilyConsentWarning {
  in_grace: boolean;
  days_remaining: number | null;
  surfaces: string[];
}

interface FamilyWarningState {
  warningAccount: string | null;
  warning: FamilyConsentWarning | null;
  lastWarningFetchDayStart: number | null;
  lastModalShownDayStart: number | null;
}

interface FamilyState extends FamilyWarningState {
  v: number;
  epoch: number;
  verificationRevision: number;
  initialized: boolean;
  linksInitialized: boolean;
  linksLoading: boolean;
  linksError: Error | null;
  loading: boolean;
  loadingTeenId: string | null;
  error: Error | null;
  failedTeenId: string | null;
  busy: string | null;
  tab: FamilyTab;
  ageGroup: FamilyAgeGroup | null;
  links: FamilyLink[];
  users: Map<string, User>;
  activity: FamilyActivityResponse | null;
  settings: Map<string, FamilyControlledSettings>;
  consents: Map<string, FamilyConsents>;
  settingsLoading: string | null;
  settingsError: Error | null;
  linkCode: FamilyInvite | null;
  products: Map<string, ShopProduct>;
  productError: boolean;
}

const guardianLimit = 3;
const initial = (): FamilyState => ({
  v: 0, epoch: 0, verificationRevision: 0, initialized: false, linksInitialized: false, linksLoading: false, linksError: null,
  loading: false, loadingTeenId: null, error: null, failedTeenId: null, busy: null, tab: "activity", ageGroup: null, links: [], users: new Map(),
  activity: null, settings: new Map(), consents: new Map(), settingsLoading: null, settingsError: null,
  linkCode: null, products: new Map(), productError: false, warning: null, warningAccount: null,
  lastWarningFetchDayStart: null, lastModalShownDayStart: null,
});
export const useFamilyCenter = defineStore<FamilyState>(initial);
let epoch = 0;
type OverviewRead = { schedules?: Map<string, FamilySchedule | null> };
type ActivityRead = { schedule?: FamilySchedule | null };
let initialRequest: OverviewRead | null = null;
let activityRequest: ActivityRead = {};
let settingsRead: { teenId: string; promise: Promise<void> } | null = null;
let prerequisiteRequest = 0;
let linksRevision = 0;
let linksRequest = 0;
let linksReadiness: Promise<void> | null = null;
let codeRead: Promise<void> | null = null;
let lastActivityAt: number | null = null;
let lastVerification: ReturnType<typeof verificationClass>;
const parentAgeAssurance = murmurhash3("2026-11-family-center-parent-age-assurance");
const parentalConsentWarning = murmurhash3("2026-07-parental-consent-warning-fetch");
let warningGeneration = 0;
let warningRead: Promise<void> | null = null;
let warningRetry: number | undefined;
let warningRetryDelay = 5_000;
let warningLifecycle = 0;

function warningDayStart(): number {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}
function warningStorageKey(account: string): string { return `ParentalConsentWarningStore:${account}`; }
function normalizeWarning(value: unknown): FamilyConsentWarning | null {
  if (typeof value !== "object" || value == null) return null;
  const raw = value as Record<string, unknown>;
  return {
    in_grace: raw.in_grace === true,
    days_remaining: typeof raw.days_remaining === "number" && Number.isFinite(raw.days_remaining) ? raw.days_remaining : null,
    surfaces: Array.isArray(raw.surfaces) ? raw.surfaces.filter((surface): surface is string => typeof surface === "string") : [],
  };
}
function warningState(state: FamilyWarningState): FamilyWarningState {
  return { warningAccount: state.warningAccount, warning: state.warning,
    lastWarningFetchDayStart: state.lastWarningFetchDayStart, lastModalShownDayStart: state.lastModalShownDayStart };
}
function restoreWarning(account: string): FamilyWarningState {
  const saved = readJSON<Partial<FamilyWarningState> | null>(warningStorageKey(account), null);
  return { warningAccount: account, warning: normalizeWarning(saved?.warning),
    lastWarningFetchDayStart: typeof saved?.lastWarningFetchDayStart === "number" ? saved.lastWarningFetchDayStart : null,
    lastModalShownDayStart: typeof saved?.lastModalShownDayStart === "number" ? saved.lastModalShownDayStart : null };
}
function persistWarning(): void {
  const state = useFamilyCenter.getState();
  if (state.warningAccount) writeJSON(warningStorageKey(state.warningAccount), {
    warning: state.warning, lastWarningFetchDayStart: state.lastWarningFetchDayStart, lastModalShownDayStart: state.lastModalShownDayStart,
  });
}
function cancelWarningRequest(): void {
  warningGeneration++;
  warningRead = null;
  globalThis.clearTimeout(warningRetry);
  warningRetry = undefined;
  warningRetryDelay = 5_000;
}

interface Session {
  epoch: number;
  account: string;
  generation: number;
  session: string;
  auth: ReturnType<typeof useUserStore.getState>["authSession"];
}
function session(): Session {
  const account = getCurrentUserId(), gateway = useLurkingStore.getState();
  if (!account || !gateway.connected) throw new DOMException("The Discord session ended", "AbortError");
  return { epoch, account, generation: gateway.generation, session: gateway.sessionId, auth: useUserStore.getState().authSession };
}
function active(s: Session): boolean {
  const gateway = useLurkingStore.getState();
  return s.epoch === epoch && s.account === getCurrentUserId() && s.generation === gateway.generation &&
    s.session === gateway.sessionId && gateway.connected && s.auth === useUserStore.getState().authSession;
}
function requireSession(s: Session): void {
  if (!active(s)) throw new DOMException("The Discord session changed", "AbortError");
}
function verificationClass() {
  const status = getCurrentUser()?.age_verification_status;
  if (status === 99999) return;
  if (status === 1) return "unverified";
  return status === 3 || status === 4 ? "adult" : "other";
}

function nextFamilySession(): FamilyState {
  epoch++;
  initialRequest = null;
  settingsRead = null;
  activityRequest = {};
  prerequisiteRequest++;
  linksRequest++;
  linksReadiness = null;
  codeRead = null;
  lastActivityAt = null;
  lastVerification = verificationClass();
  cancelWarningRequest();
  const previous = useFamilyCenter.getState(), account = getCurrentUserId();
  const warning = account ? previous.warningAccount === account ? warningState(previous) : restoreWarning(account) : {};
  return { ...initial(), ...warning, epoch };
}
export function resetFamilyCenter(): void {
  useFamilyCenter.setState(nextFamilySession());
}
function errorValue(error: unknown): Error { return error instanceof Error ? error : new Error(String(error)); }
export function familyLinkTimestamp(link: FamilyLink) { return Date.parse(link.updated_at ?? link.created_at); }
function visibleLink(link: FamilyLink) {
  return link.link_status === LinkStatus.Active || link.link_status === LinkStatus.Pending;
}
function sameConnection(a: FamilyLink, b: FamilyLink) {
  return a.user_id === b.user_id && a.created_at === b.created_at && a.requestor_id === b.requestor_id && a.link_type === b.link_type;
}
function applyLinks(links: FamilyLink[], users?: User[]): boolean {
  linksRevision = recordFamilyLinks();
  const state = useFamilyCenter.getState();
  const teen = state.loadingTeenId ?? state.failedTeenId ?? state.activity?.teen_audit_log?.teen_user_id;
  const nextUsers = new Map<string, User>();
  const retained = new Set<string>();
  let needsProfiles = false, parent = false;
  for (const link of links) {
    if (!visibleLink(link)) continue;
    const id = link.user_id;
    const previous = state.links.find((old) => sameConnection(old, link) && visibleLink(old));
    const profile = users?.find((user) => user.id === id && user.username) ?? state.users.get(id) ?? getUser(id);
    if (profile?.username) nextUsers.set(id, profile);
    else if (!previous || !state.linksInitialized) needsProfiles = true;
    if (link.link_status !== LinkStatus.Active || link.link_type !== LinkType.Child) continue;
    parent = true;
    if (previous?.link_status === LinkStatus.Active) retained.add(id);
  }
  const managed = links.some(activeGuardian);
  const removed = teen != null && (teen === getCurrentUserId() ? !managed : !retained.has(teen));
  const canInvite = !parent && countGuardians(links) < guardianLimit;
  if (!canInvite) codeRead = null;
  if (removed) {
    activityRequest = {};
    settingsRead = null;
  }
  if (state.linksInitialized && initialRequest?.schedules) {
    for (const id of initialRequest.schedules.keys()) {
      if (id !== getCurrentUserId() && !retained.has(id)) initialRequest.schedules.delete(id);
    }
  }
  useFamilyCenter.setState({
    links: links.length > 1 ? links.toSorted((a, b) => familyLinkTimestamp(a) - familyLinkTimestamp(b)) : links,
    linksInitialized: true, linksError: null, users: nextUsers,
    linkCode: canInvite ? state.linkCode : null,
    ...(removed ? { activity: null, loadingTeenId: null, failedTeenId: null, productError: false, products: new Map(),
      settingsLoading: null, settingsError: null, tab: state.tab === "content" || state.tab === "privacy" ? "activity" : state.tab } : {}),
    settings: new Map([...state.settings].filter(([id]) => retained.has(id))),
    consents: new Map([...state.consents].filter(([id]) => retained.has(id))),
  });
  if (state.linksInitialized && familyIsManaged(state) !== managed) {
    if (!managed || state.warning?.surfaces.includes("banner")) {
      if (warningLifecycle) void fetchFamilyConsentWarning({ force: true });
      else cancelWarningRequest();
    } else cancelWarningRequest();
  }
  return needsProfiles;
}
export function incomingFamilyRequests(state: FamilyState): number {
  const account = getCurrentUserId();
  if (!account) return 0;
  let count = 0;
  for (const link of state.links) {
    if (link.link_status === LinkStatus.Pending && link.requestor_id !== account) count++;
  }
  return count;
}

export function familyWarningDays(state: FamilyState): number | null {
  const warning = state.warning;
  if (familyIsManaged(state) || !warning?.surfaces.includes("banner") || warning.days_remaining == null ||
    !Number.isFinite(warning.days_remaining) || warning.days_remaining < 0) return null;
  return warning.days_remaining;
}

export function familyIsParent(state = useFamilyCenter.getState()): boolean {
  return state.ageGroup === "adult" || state.links.some((link) => link.link_type === LinkType.Child && link.link_status === LinkStatus.Active);
}
function activeGuardian(link: FamilyLink): boolean {
  return link.link_type === LinkType.Parent && link.link_status === LinkStatus.Active;
}
export function familyIsManaged(state = useFamilyCenter.getState()): boolean {
  return state.links.some(activeGuardian);
}
function countGuardians(links: FamilyLink[]) {
  return links.reduce((count, link) => activeGuardian(link) ? count + 1 : count, 0);
}
export function familyGuardianCount(state = useFamilyCenter.getState()): number {
  return countGuardians(state.links);
}
export function showDowntimeSettings(state = useFamilyCenter.getState()): boolean {
  return (state.ageGroup === "teen" || state.ageGroup === "unconfirmed") && familyIsManaged(state);
}

export async function initializeDowntimeSettings(): Promise<void> {
  const state = useFamilyCenter.getState();
  if (!familyIsManaged(state) || state.ageGroup != null || state.loading) return;
  await fetchFamilyCenter({ ifStale: true });
}

export function familyConnectionLimit(state = useFamilyCenter.getState()): number { return familyIsParent(state) ? 8 : guardianLimit; }
export function selectFamilyTab(tab: FamilyTab): void { useFamilyCenter.setState({ tab }); }

export function familyShortcutEnabled() {
  return setting("privacy", "familyCenterEnabledV2") === true;
}

function shouldDefaultShortcut() {
  const state = useFamilyCenter.getState();
  return state.initialized && state.ageGroup === "adult" && setting("versions") != null &&
    setting("privacy", "familyCenterEnabledV2") === undefined;
}

export async function setFamilyShortcut(value: boolean | "default"): Promise<void> {
  if (value === "default" && !shouldDefaultShortcut()) return;
  const s = session();
  await updateUserSettings(() => {
    requireSession(s);
    if (value === "default" && !shouldDefaultShortcut()) throw new DOMException("Family Center preference changed", "AbortError");
    return { privacy: { familyCenterEnabledV2: value === "default" || value } };
  });
  requireSession(s);
}

export function familyCanManageTeen(id: string, state = useFamilyCenter.getState()): boolean {
  return state.ageGroup != null && (state.ageGroup === "adult" || getUserExperimentBucket(parentAgeAssurance) !== 1) &&
    state.links.some((link) => link.user_id === id && link.link_type === LinkType.Child && link.link_status === LinkStatus.Active);
}
function requireTeen(id: string): void {
  if (!familyCanManageTeen(id)) throw new DOMException("The family connection changed", "AbortError");
}
async function productsFor(activity: FamilyActivity | undefined, s: Session): Promise<void> {
  if (!activity) return;
  const revision = activityRequest;
  const ids = new Set<string>();
  for (const invoice of activity.invoices ?? []) {
    const id = familyInvoiceItem(invoice)?.sku_id;
    if (id) ids.add(id);
  }
  for (const gift of activity.gifts ?? []) if (gift.sku_id) ids.add(gift.sku_id);
  if (!ids.size) return;
  let failed = false;
  await Promise.all([...ids].map(async (id) => {
    if (useFamilyCenter.getState().products.has(id)) return;
    try {
      const product = await api<ShopProduct>("GET", `/collectibles-products/${encodeURIComponent(id)}`, undefined, { locale: [getLocale()] });
      requireSession(s);
      if (revision !== activityRequest) return;
      if (product.sku_id !== id || !product.name) throw new Error("Unexpected collectible");
      const products = new Map(useFamilyCenter.getState().products);
      products.set(id, product);
      useFamilyCenter.setState({ products });
    } catch {
      requireSession(s);
      failed = true;
    }
  }));
  if (failed && revision === activityRequest) useFamilyCenter.setState({ productError: true });
}
export async function retryFamilyProducts(log: FamilyActivity): Promise<void> {
  const state = useFamilyCenter.getState();
  if (!state.productError || state.activity?.teen_audit_log !== log) return;
  const s = session();
  useFamilyCenter.setState({ productError: false });
  await productsFor(log, s);
}
export async function fetchFamilyCenter({ background = false, ifStale = false } = {}): Promise<void> {
  const { loading, loadingTeenId, error } = useFamilyCenter.getState();
  if ((background || ifStale) && (loading || loadingTeenId)) return;
  if (ifStale && !error && lastActivityAt != null && Date.now() - lastActivityAt <= 30_000) return;
  const s = session(), revision = linksRevision, selection = activityRequest;
  const request: OverviewRead = {};
  initialRequest = request;
  if (!background) useFamilyCenter.setState({ loading: true, error: null, productError: false });
  try {
    const response = await api<FamilyInitialResponse>("GET", "/family-center/@me");
    requireSession(s);
    if (request !== initialRequest) return;
    if (selection !== activityRequest) {
      if (!background) useFamilyCenter.setState({ loading: false });
      return;
    }
    lastActivityAt = Date.now();
    const { linked_users, users, age_group, ...activity } = response;
    const staleLinks = revision !== linksRevision;
    if (!staleLinks) applyLinks(linked_users, users);
    const teenId = activity.teen_audit_log?.teen_user_id;
    const { activity: current, failedTeenId, ageGroup, links } = useFamilyCenter.getState();
    const selected = failedTeenId ?? current?.teen_audit_log?.teen_user_id;
    const changedTeen = teenId !== selected;
    if (background && changedTeen && selected && age_group === ageGroup) {
      if (useFamilyCenter.getState().error) useFamilyCenter.setState({ error: null });
      return;
    }
    if (changedTeen) settingsRead = null;
    const schedule = teenId ? request.schedules?.get(teenId) : undefined;
    if (schedule !== undefined) activity.restricted_schedule = schedule;
    activityRequest = {};
    if (activity.teen_audit_log) activity.teen_audit_log = mergeFamilyActivity(activity.teen_audit_log);
    const allowed = teenId == null || links.some((link) =>
      link.link_status === LinkStatus.Active && (teenId === s.account ? link.link_type === LinkType.Parent :
        link.user_id === teenId && link.link_type === LinkType.Child) &&
      (!staleLinks || linked_users.some((old) => old.link_status === LinkStatus.Active && sameConnection(old, link))));
    const eligible = age_group === "teen" || age_group === "unconfirmed";
    if (!eligible) codeRead = null;
    useFamilyCenter.setState({
      ...(!eligible ? { linkCode: null } : {}),
      initialized: true, ageGroup: age_group ?? null, activity: allowed ? activity : null, loading: false, error: null,
      loadingTeenId: null, failedTeenId: null, productError: false,
      ...(!allowed || changedTeen ? { products: new Map(), settingsLoading: null, settingsError: null } : {}),
    });
    if (allowed) await productsFor(activity.teen_audit_log, s);
  } catch (error) {
    if (!background && active(s) && request === initialRequest) {
      useFamilyCenter.setState({ loading: false, error: selection === activityRequest ? errorValue(error) : null });
    }
    throw error;
  } finally {
    if (request === initialRequest) initialRequest = null;
  }
}
export function fetchFamilyConsentWarning({ force = false } = {}): Promise<void> {
  if (getUserExperimentBucket(parentalConsentWarning) !== 1 || !getCurrentUserId() || !useLurkingStore.getState().connected) return Promise.resolve();
  if (force) cancelWarningRequest();
  if (warningRead) return warningRead;
  const s = session();
  if (useFamilyCenter.getState().warningAccount !== s.account) useFamilyCenter.setState(restoreWarning(s.account));
  if (!force && (warningRetry != null || useFamilyCenter.getState().lastWarningFetchDayStart === warningDayStart())) return Promise.resolve();
  const generation = warningGeneration;
  const current = () => generation === warningGeneration && active(s);
  const pending = api<unknown>("GET", "/users/@me/parental-consent/warning").then((response) => {
    if (!current()) return;
    warningRetryDelay = 5_000;
    globalThis.clearTimeout(warningRetry);
    warningRetry = undefined;
    warningRead = null;
    useFamilyCenter.setState({ warning: normalizeWarning(response), lastWarningFetchDayStart: warningDayStart() });
    persistWarning();
  }).catch(() => {
    if (!current() || !warningLifecycle || warningRetry != null) return;
    warningRetryDelay = Math.min(warningRetryDelay + 2 * warningRetryDelay * Math.random(), 300_000);
    warningRetry = window.setTimeout(() => {
      warningRetry = undefined;
      if (current()) void fetchFamilyConsentWarning();
    }, warningRetryDelay);
  }).finally(() => {
    if (generation === warningGeneration) warningRead = null;
  });
  warningRead = pending;
  return pending;
}

function refreshConsentWarning(): void {
  if (!warningLifecycle || getUserExperimentBucket(parentalConsentWarning) !== 1 ||
    !getCurrentUserId() || !useLurkingStore.getState().connected) return;
  void fetchFamilyConsentWarning();
  void ensureFamilyCenter().catch(() => undefined);
}

export function startFamilyConsentWarningLifecycle(): () => void {
  warningLifecycle++;
  const focus = () => { if (document.visibilityState === "visible") refreshConsentWarning(); };
  window.addEventListener("focus", focus);
  document.addEventListener("visibilitychange", focus);
  refreshConsentWarning();
  return () => {
    window.removeEventListener("focus", focus);
    document.removeEventListener("visibilitychange", focus);
    if (--warningLifecycle === 0) cancelWarningRequest();
  };
}

function modalWarning(state: FamilyState): FamilyConsentWarning | null {
  const warning = state.warning;
  return state.warningAccount === getCurrentUserId() && state.linksInitialized && !familyIsManaged(state) &&
    state.lastWarningFetchDayStart === warningDayStart() && warning?.surfaces.includes("modal") &&
    warning.days_remaining != null && Number.isFinite(warning.days_remaining) && warning.days_remaining >= 0 ? warning : null;
}

export interface FamilyConsentWarningPresentation {
  warning: FamilyConsentWarning;
  daysRemaining: number;
  isCurrent(): boolean;
  markShown(): boolean;
  primaryDestination(): "requests" | "connect" | null;
}

export function presentFamilyConsentWarning(): FamilyConsentWarningPresentation | null {
  const state = useFamilyCenter.getState(), warning = modalWarning(state), days = warning?.days_remaining;
  if (!warning || days == null || warningRead != null || warningRetry != null ||
    state.lastModalShownDayStart === warningDayStart() || !useLurkingStore.getState().connected) return null;
  const s = session(), generation = warningGeneration;
  let shown = false;
  const isCurrent = () => generation === warningGeneration && active(s) && modalWarning(useFamilyCenter.getState()) === warning;
  return {
    warning, daysRemaining: days, isCurrent,
    markShown() {
      if (!isCurrent()) return false;
      if (shown) return true;
      if (useFamilyCenter.getState().lastModalShownDayStart === warningDayStart()) return false;
      shown = true;
      useFamilyCenter.setState({ lastModalShownDayStart: warningDayStart() });
      persistWarning();
      return true;
    },
    primaryDestination() {
      if (!shown || !isCurrent()) return null;
      return useFamilyCenter.getState().links.some((link) => link.link_type === LinkType.Parent &&
        link.link_status === LinkStatus.Pending && link.requestor_id !== s.account) ? "requests" : "connect";
    },
  };
}
export async function fetchFamilyLinkedUsers(): Promise<void> {
  const s = session(), request = ++linksRequest, revision = linksRevision;
  useFamilyCenter.setState({ linksLoading: true, linksError: null });
  try {
    const response = await api<FamilyLinkedResponse>("GET", "/users/@me/linked-users");
    requireSession(s);
    if (request !== linksRequest) return;
    if (revision === linksRevision) applyLinks(response.linked_users, response.users);
    else {
      const state = useFamilyCenter.getState();
      let profiles: Map<string, User> | undefined;
      for (const link of state.links) {
        if (!visibleLink(link) || state.users.has(link.user_id) ||
            !response.linked_users.some((old) => visibleLink(old) && sameConnection(old, link))) continue;
        const profile = response.users.find((user) => user.id === link.user_id && user.username);
        if (profile) (profiles ??= new Map(state.users)).set(profile.id, profile);
      }
      if (profiles) useFamilyCenter.setState({ users: profiles });
    }
    useFamilyCenter.setState({ linksLoading: false });
  } catch (error) {
    if (active(s) && request === linksRequest) useFamilyCenter.setState({ linksLoading: false, linksError: errorValue(error) });
    throw error;
  }
}

export function ensureFamilyCenter(): Promise<void> {
  if (useFamilyCenter.getState().linksInitialized) return Promise.resolve();
  if (linksReadiness) return linksReadiness;
  const pending = fetchFamilyLinkedUsers().finally(() => {
    if (linksReadiness === pending) linksReadiness = null;
  });
  linksReadiness = pending;
  return pending;
}
export async function fetchFamilyActivity(teenId: string): Promise<void> {
  const s = session();
  requireTeen(teenId);
  const request: ActivityRead = {};
  activityRequest = request;
  settingsRead = null;
  useFamilyCenter.setState({ activity: null, loadingTeenId: teenId, failedTeenId: null, productError: false, products: new Map(), settingsLoading: null, settingsError: null });
  try {
    const response = await api<FamilyActivityResponse>("GET", `/family-center/${encodeURIComponent(teenId)}/activity`);
    requireSession(s);
    requireTeen(teenId);
    if (request !== activityRequest) return;
    if (response.teen_audit_log?.teen_user_id !== teenId) throw new Error("Received activity for a different family member");
    lastActivityAt = Date.now();
    const log = mergeFamilyActivity(response.teen_audit_log);
    const activity = { ...response, teen_audit_log: log };
    if (request.schedule !== undefined) activity.restricted_schedule = request.schedule;
    useFamilyCenter.setState({ activity, loadingTeenId: null });
    await productsFor(log, s);
  } catch (error) {
    if (active(s) && request === activityRequest) useFamilyCenter.setState({ loadingTeenId: null, failedTeenId: teenId });
    throw error;
  } finally {
    request.schedule = undefined;
  }
}
async function mutate<T>(name: string, operation: (s: Session) => Promise<T>): Promise<T> {
  const s = session();
  if (useFamilyCenter.getState().busy) throw new DOMException("A family request is in progress", "InvalidStateError");
  useFamilyCenter.setState({ busy: name });
  try { return await operation(s); }
  finally { if (active(s)) useFamilyCenter.setState({ busy: null }); }
}
export async function fetchMoreFamilyActivity(type: ActivityType): Promise<boolean> {
  return mutate(`more:${type}`, async (s) => {
    const log = useFamilyCenter.getState().activity?.teen_audit_log;
    const last = log?.actions.findLast((action) => action.display_type === type);
    if (!log || !last) throw new DOMException("No family activity cursor", "InvalidStateError");
    const request = activityRequest;
    const response = await api<FamilyActivityResponse>("GET", `/family-center/more-activity/${encodeURIComponent(log.teen_user_id)}/${type}/${encodeURIComponent(log.range_start_id)}/${encodeURIComponent(last.event_id)}`);
    requireSession(s);
    if (request !== activityRequest || useFamilyCenter.getState().activity?.teen_audit_log !== log) throw new DOMException("Family activity changed", "AbortError");
    if (log.teen_user_id !== getCurrentUserId()) requireTeen(log.teen_user_id);
    const more = response.teen_audit_log;
    if (!more || more.teen_user_id !== log.teen_user_id || more.range_start_id !== log.range_start_id) throw new Error("Received activity for a different family range");
    const merged = mergeFamilyActivity(log, more);
    const advanced = merged.actions.findLast((action) => action.display_type === type) !== last;
    useFamilyCenter.setState(({ activity }) => ({ activity: { ...activity, teen_audit_log: merged } }));
    await productsFor(more, s);
    return advanced;
  });
}
export function canInviteGuardian(state = useFamilyCenter.getState()): boolean {
  return state.initialized && (state.ageGroup === "teen" || state.ageGroup === "unconfirmed") &&
    !familyIsParent(state) && familyGuardianCount(state) < guardianLimit;
}

export function onIncomingFamilyRequest(close: () => void) {
  return useFamilyCenter.subscribe((state, previous) => {
    if (state.links !== previous.links && previous.linksInitialized && incomingFamilyRequests(state) > incomingFamilyRequests(previous)) close();
  });
}

export function currentFamilyInvite(): FamilyInvite | null {
  const state = useFamilyCenter.getState();
  return state.linkCode && state.linkCode.expiresAt > Date.now() && canInviteGuardian(state) ? state.linkCode : null;
}

export async function fetchFamilyLinkCode(): Promise<void> {
  const s = session();
  if (!canInviteGuardian()) throw new DOMException("Family invitation unavailable", "InvalidStateError");
  if (codeRead) return codeRead;
  if (useFamilyCenter.getState().linkCode && !currentFamilyInvite()) useFamilyCenter.setState({ linkCode: null });
  const pending = api<{ link_code: string; expires_at: number }>("GET", "/family-center/@me/link-code").then(({ link_code, expires_at }) => {
    requireSession(s);
    if (codeRead !== pending || !canInviteGuardian()) throw new DOMException("Family invitation changed", "AbortError");
    if (typeof link_code !== "string" || !link_code || link_code === "." || link_code === ".." ||
      /[\u0000-\u001f\u007f]/.test(link_code) || !Number.isSafeInteger(expires_at) || expires_at <= Date.now()) {
      throw new Error("Invalid family invitation");
    }
    const url = `https://discord.com/feature/family-center/my-family/${s.account}/${encodeURIComponent(link_code)}`;
    if (url.length > 2331) throw new Error("Family invitation exceeds QR capacity");
    useFamilyCenter.setState({ linkCode: { url, expiresAt: expires_at } });
  }).finally(() => { if (codeRead === pending) codeRead = null; });
  codeRead = pending;
  return pending;
}
const prerequisiteStates = ["ready", "invalid_link_code", "already_connected", "verified_teen_blocked", "requires_adult_verification"] as const;
function validatePrerequisites(result: FamilyPrerequisites, teenId: string) {
  const states = prerequisiteStates.filter((key) => Object.hasOwn(result, key));
  const value = Reflect.get(result, states[0]);
  if (states.length !== 1 || !(value === true || value && typeof value === "object" && !Array.isArray(value))) {
    throw new Error("Unrecognized family connection status");
  }
  const teen = "teen_identity" in result ? result.teen_identity : null;
  if (teen != null && (teen.id !== teenId || typeof teen.username !== "string" ||
    teen.global_name != null && typeof teen.global_name !== "string" || teen.avatar != null && typeof teen.avatar !== "string")) {
    throw new Error("Unexpected family connection identity");
  }
}

export async function inspectFamilyConnection(teenId: string, code: string, mounted: () => boolean) {
  const request = ++prerequisiteRequest;
  const panel = privatePanelSession(() => request === prerequisiteRequest && mounted());
  const eligible = () => useFamilyCenter.getState().ageGroup !== "teen" || getUserExperimentBucket(parentAgeAssurance) === 1;
  if (!eligible() || teenId === panel.account) throw new DOMException("Ineligible family connection", "InvalidStateError");
  const result = await panel.request<FamilyPrerequisites>("GET", "/family-center/connection-prerequisites", undefined, { teen_id: [teenId], link_code: [code] });
  panel.assertCurrent();
  validatePrerequisites(result, teenId);
  if (!("ready" in result)) return { result, send: null };

  const send = () => mutate("request", async () => {
    panel.assertCurrent();
    if (!eligible()) throw new DOMException("Family eligibility changed", "InvalidStateError");
    const revision = linksRevision;
    const response = await panel.request<FamilyLinkedResponse>("POST", "/users/@me/linked-users", { recipient_id: teenId, code });
    panel.assertCurrent();
    if (revision === linksRevision) applyLinks(response.linked_users, response.users);
    else await fetchFamilyLinkedUsers();
    panel.assertCurrent();
    prerequisiteRequest++;
  });
  return { result, send };
}

export type FamilyLinkAction = "accept" | "decline" | "cancel" | "disconnect";

export function canChangeFamilyConnection(expected: FamilyLink, action: FamilyLinkAction): boolean {
  const state = useFamilyCenter.getState(), me = getCurrentUserId();
  if (!state.linksInitialized) return false;
  const link = state.links.find((candidate) => candidate.user_id === expected.user_id);
  if (!me || !link || link.requestor_id !== expected.requestor_id || link.link_type !== expected.link_type ||
    link.link_status !== expected.link_status || link.created_at !== expected.created_at || link.updated_at !== expected.updated_at ||
    link.teen_requires_parental_consent !== expected.teen_requires_parental_consent) return false;
  if (action === "disconnect") return link.link_status === LinkStatus.Active;
  if (link.link_status !== LinkStatus.Pending) return false;
  if (action === "cancel") return link.requestor_id === me && link.link_type === LinkType.Child;
  if (link.requestor_id !== link.user_id || link.link_type !== LinkType.Parent || familyIsParent(state)) return false;
  return action === "decline" || state.links.filter((item) => item.link_status === LinkStatus.Active).length < familyConnectionLimit(state);
}

export async function changeFamilyConnection(link: FamilyLink, action: FamilyLinkAction, mounted: () => boolean): Promise<void> {
  const panel = privatePanelSession(() => mounted() && canChangeFamilyConnection(link, action));
  return mutate(action, async () => {
    const status = action === "accept" ? LinkStatus.Active : action === "decline" ? LinkStatus.Declined : LinkStatus.Inactive;
    const revision = linksRevision;
    const response = await panel.request<FamilyLink[]>(action === "cancel" ? "DELETE" : "PATCH", "/users/@me/linked-users",
      { linked_user_id: link.user_id, ...(action === "cancel" ? {} : { link_status: status }) });
    panel.assertCurrent();
    if (revision === linksRevision) applyLinks(response);
    else await fetchFamilyLinkedUsers();
  });
}

function managing(teenId: string) {
  const state = useFamilyCenter.getState();
  return state.activity?.teen_audit_log?.teen_user_id === teenId && familyCanManageTeen(teenId, state);
}

export async function fetchFamilySettings(teenId: string): Promise<void> {
  if (!managing(teenId)) throw new DOMException("The selected family member changed", "AbortError");
  if (settingsRead?.teenId === teenId) return settingsRead.promise;
  const panel = privatePanelSession(() => managing(teenId) && settingsRead?.promise === promise);
  const read = async () => {
    const response = await panel.request<FamilySettingsResponse>("GET", `/family-center/${encodeURIComponent(teenId)}/settings-and-consents`);
    panel.assertCurrent();
    if (response.settings == null) throw new Error("Missing family settings");
    const state = useFamilyCenter.getState();
    useFamilyCenter.setState({
      settings: new Map(state.settings).set(teenId, decodeFamilySettings(response.settings)),
      consents: new Map(state.consents).set(teenId, response.consents),
    });
  };
  const promise: Promise<void> = Promise.resolve().then(read);
  settingsRead = { teenId, promise };
  useFamilyCenter.setState({ settingsLoading: teenId, settingsError: null });
  try { await promise; }
  catch (error) {
    if (settingsRead?.promise === promise) useFamilyCenter.setState({ settingsError: errorValue(error) });
    throw error;
  } finally {
    if (settingsRead?.promise === promise) {
      settingsRead = null;
      useFamilyCenter.setState({ settingsLoading: null });
    }
  }
}

function settingsPanel(teenId: string, mounted: () => boolean) {
  const { settings, consents } = useFamilyCenter.getState();
  const current = settings.get(teenId), currentConsents = consents.get(teenId);
  const panel = privatePanelSession(() => {
    const state = useFamilyCenter.getState();
    return mounted() && managing(teenId) && state.settingsLoading !== teenId &&
      state.settings.get(teenId) === current && state.consents.get(teenId) === currentConsents;
  });
  panel.assertCurrent();
  if (!current) throw new DOMException("Family settings are not loaded", "InvalidStateError");
  return { current, panel };
}

export async function updateFamilySettings(teenId: string, section: "privacy" | "textAndImages" | "safetySettings", changes: Record<string, unknown>, mounted: () => boolean): Promise<void> {
  return mutate("settings", async () => {
    const { current, panel } = settingsPanel(teenId, mounted);
    if (section === "privacy" && changes.defaultMessageRequestRestricted === true && requiresDMVerification()) {
      throw new DOMException("Confirm your age before changing message requests", "NotAllowedError");
    }
    const response = await panel.request<{ settings: string }>("PATCH", `/family-center/${encodeURIComponent(teenId)}/settings-proto`,
      { settings: encodeFamilySettings({ [section]: { ...current[section], ...changes } }) });
    panel.assertCurrent();
    const updated = decodeFamilySettings(response.settings);
    if (!updated[section]) throw new Error("Missing updated family settings");
    const settings = new Map(useFamilyCenter.getState().settings);
    settings.set(teenId, { ...current, ...updated });
    useFamilyCenter.setState({ settings });
  });
}
export async function updateFamilyConsent(teenId: string, consent: keyof FamilyConsents, enabled: boolean, mounted: () => boolean): Promise<void> {
  return mutate("consent", async () => {
    const { panel } = settingsPanel(teenId, mounted);
    const response = await panel.request<FamilyConsents>("PATCH", `/family-center/${encodeURIComponent(teenId)}/consents`,
      { grant: enabled ? [consent] : [], revoke: enabled ? [] : [consent] });
    panel.assertCurrent();
    useFamilyCenter.setState({ consents: new Map(useFamilyCenter.getState().consents).set(teenId, response) });
  });
}
type ScheduleChange =
  | { kind: "save"; id?: string; rule: Omit<FamilyScheduleRule, "rule_id"> }
  | { kind: "toggle"; id: string; enabled: boolean }
  | { kind: "delete"; id: string };

function receiveSchedule(userId: string, schedule: FamilySchedule | null): void {
  const { activity, loadingTeenId, links, linksInitialized } = useFamilyCenter.getState();
  if (userId === loadingTeenId) activityRequest.schedule = schedule;
  if (initialRequest && (!linksInitialized || userId === getCurrentUserId() ||
    links.some((link) => link.user_id === userId && link.link_type === LinkType.Child && link.link_status === LinkStatus.Active))) {
    (initialRequest.schedules ??= new Map()).set(userId, schedule);
  }
  if (activity?.teen_audit_log?.teen_user_id === userId) {
    useFamilyCenter.setState({ activity: { ...activity, restricted_schedule: schedule } });
  }
}

export async function changeFamilySchedule(reviewed: FamilyActivityResponse, change: ScheduleChange, mounted: () => boolean): Promise<void> {
  const teenId = reviewed.teen_audit_log?.teen_user_id;
  if (!teenId) throw new DOMException("Missing family member", "AbortError");
  const { id } = change;
  const panel = privatePanelSession(() => {
    const { activity } = useFamilyCenter.getState();
    return mounted() && familyCanManageTeen(teenId) && activity?.teen_audit_log?.teen_user_id === teenId &&
      activity.restricted_schedule === reviewed.restricted_schedule &&
      (id == null || !!activity.restricted_schedule?.rules.some((rule) => rule.rule_id === id));
  });
  return mutate("schedule", async () => {
    const path = `/family-center/${encodeURIComponent(teenId)}/restricted-schedule/${id == null ? "rule" : `rules/${encodeURIComponent(id)}`}`;
    const response = change.kind === "delete" ? await panel.request<FamilySchedule>("DELETE", path) :
      await panel.request<FamilySchedule>(id == null ? "POST" : "PATCH", path, change.kind === "toggle" ? { enabled: change.enabled } : change.rule);
    panel.assertCurrent();
    receiveSchedule(teenId, response);
  });
}
function guardianChannel(channel: Channel, ids: string[]): boolean {
  const type = ids.length > 1 ? ChannelType.GROUP_DM : ChannelType.DM;
  if (channel?.type !== type || channel.guild_id != null || !snowflake(channel.id)) return false;
  const { recipient_ids: recipients, recipients: users } = channel;
  if (recipients != null && (!Array.isArray(recipients) || recipients.length !== ids.length || !ids.every((id) => recipients.includes(id)))) return false;
  if (users == null) return recipients != null;
  if (!Array.isArray(users) || users.length > ids.length || !recipients && users.length !== ids.length) return false;
  return users.every((user, i) => ids.includes(user?.id) && users.findIndex((other) => other.id === user.id) === i);
}

export async function messageFamilyGuardians(mounted: () => boolean, beforeTransition?: () => void): Promise<void> {
  return mutate("message", async (s) => {
    const state = useFamilyCenter.getState();
    const reviewed = state.links.filter(activeGuardian);
    const ids = reviewed.map((link) => link.user_id);
    if (!ids.length || ids.length > guardianLimit || ids.some((id, i) => !snowflake(id) || id === s.account || ids.indexOf(id) !== i)) {
      throw new DOMException("Invalid guardian list", "InvalidStateError");
    }
    if (!state.linksInitialized) {
      if (!mounted()) throw new DOMException("The private panel was closed", "AbortError");
      await ensureFamilyCenter();
      requireSession(s);
      const current = useFamilyCenter.getState();
      if (!current.linksInitialized || familyGuardianCount(current) !== reviewed.length ||
          !reviewed.every((old) => current.links.some((link) => activeGuardian(link) && sameConnection(old, link)))) {
        throw new DOMException("The guardian list changed", "AbortError");
      }
    }
    const revision = linksRevision;
    const panel = privatePanelSession(() => mounted() && revision === linksRevision && !useFamilyCenter.getState().linksError && active(s));
    panel.assertCurrent();
    const existing = getPrivateChannels().find((channel) => guardianChannel(channel, ids));
    const channel = existing ?? await panel.request<Channel>("POST", "/users/@me/channels", { recipients: ids });
    panel.assertCurrent();
    if (!existing) {
      if (!guardianChannel(channel, ids)) throw new Error("Unexpected guardian conversation");
      const current = getChannel(channel.id);
      if (current && !guardianChannel(current, ids)) throw new DOMException("The conversation changed", "AbortError");
      if (!current) emit("CHANNEL_CREATE", channel);
    }
    beforeTransition?.();
    closeSettings();
    navigate(channelPath(null, channel.id), { replace: !!existing && ids.length > 1 });
  });
}
interface FamilyUserUpdate { id: string; linked_users?: FamilyLink[]; restricted_schedule?: FamilySchedule | null }
interface FamilyReady {
  user: FamilyUserUpdate;
  linked_users?: FamilyLink[];
  users?: User[];
}
on<FamilyReady>("READY", (ready) => {
  resetFamilyCenter();
  if (ready.user.id !== getCurrentUserId()) return;
  const links = ready.user.linked_users !== undefined ? ready.user.linked_users : ready.linked_users;
  if (Array.isArray(links)) {
    const ids = new Set(links.map((link) => link.user_id));
    applyLinks(links, ready.users?.filter((user) => ids.has(user.id)));
  }
  refreshConsentWarning();
});
on("LOGOUT", () => {
  const account = useFamilyCenter.getState().warningAccount;
  if (account) globalThis.localStorage?.removeItem(warningStorageKey(account));
  resetFamilyCenter();
});
on(["POST_CONNECTION_OPEN", "CONNECTION_OPEN"], refreshConsentWarning);
on<{ focused: boolean }>("WINDOW_FOCUS", ({ focused }) => { if (focused) refreshConsentWarning(); });
on<{ visible: boolean }>("WINDOW_VISIBILITY_CHANGE", ({ visible }) => { if (visible) refreshConsentWarning(); });
useExperimentStore.subscribe(refreshConsentWarning);
on<{ userId: string; restrictedSchedule: FamilySchedule | null }>("USER_RESTRICTED_SCHEDULE_UPDATE",
  ({ userId, restrictedSchedule }) => receiveSchedule(userId, restrictedSchedule));
function receiveFamilyUser(user: FamilyUserUpdate): void {
  if (user.restricted_schedule !== undefined) receiveSchedule(user.id, user.restricted_schedule);
  if (user.id !== getCurrentUserId() || !Array.isArray(user.linked_users)) return;
  const missingProfiles = applyLinks(user.linked_users);
  if (missingProfiles && useLurkingStore.getState().connected) void fetchFamilyLinkedUsers().catch(() => undefined);
}
on<{ userId: string }>("USER_CHANGE", ({ userId }) => {
  if (userId !== getCurrentUserId()) return;
  const next = verificationClass();
  if (next === undefined || next === lastVerification) return;
  lastVerification = next;
  lastActivityAt = null;
  initialRequest = null;
  activityRequest = {};
  prerequisiteRequest++;
  settingsRead = null;
  codeRead = null;
  useFamilyCenter.setState((state) => ({
    verificationRevision: state.verificationRevision + 1, initialized: false, ageGroup: null,
    loading: false, loadingTeenId: null, error: null, activity: null, failedTeenId: null,
    settings: new Map(), consents: new Map(), settingsLoading: null, settingsError: null,
    products: new Map(), productError: false, linkCode: null,
    tab: state.tab === "content" || state.tab === "privacy" ? "activity" : state.tab,
  }));
});
on<FamilyUserUpdate>("USER_UPDATE", receiveFamilyUser);
on<{ user: FamilyUserUpdate }>("CURRENT_USER_UPDATE", ({ user }) => receiveFamilyUser(user));
useUserStore.subscribe((state, previous) => {
  if (state.currentUserId !== previous.currentUserId || state.authSession?.hash !== previous.authSession?.hash) {
    if (!state.currentUserId && previous.currentUserId) globalThis.localStorage?.removeItem(warningStorageKey(previous.currentUserId));
    resetFamilyCenter();
  } else if (state.authSession !== previous.authSession) {
    const next = nextFamilySession();
    next.links = useFamilyCenter.getState().links.filter(activeGuardian);
    useFamilyCenter.setState(next);
  }
});
useLurkingStore.subscribe((state, previous) => {
  if (state.generation === previous.generation && state.sessionId === previous.sessionId && state.connected === previous.connected) return;
  resetFamilyCenter();
  if (state.connected && previous.connected && state.generation === previous.generation && !previous.sessionId && state.sessionId && getCurrentUserId()) {
    void ensureFamilyCenter().catch(() => undefined);
  }
  if (state.connected) refreshConsentWarning();
});
