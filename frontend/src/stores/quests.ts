import { defineStore, readJSON, touch, writeJSON } from "./core";
import { on } from "./dispatcher";
import { getCurrentUser, getCurrentUserId } from "./user";
import { getUserExperimentBucket } from "./experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import { useLurkingStore } from "./lurking";
import { surveyAction } from "./surveys";
import { t } from "@/i18n";
import { api, DiscordAPIError, requestInSession } from "./actions/messages";
import { snowflake } from "@/utils/snowflake";
import { questEnded, questTasks, rewardEnded, type Quest, type QuestClaim, type QuestConfig, type QuestHero, type QuestList, type QuestRewardCode, type QuestStatus, type QuestTask } from "@/views/quests/data";
import { QuestContent, type QuestPlatform, type QuestSurface } from "@/views/quests/state";

export const useQuestStore = defineStore(() => ({
  v: 0, quests: new Map<string, Quest>(), excluded: new Set<string>(), replacements: new Map<string, string>(), eligible: new Set<string>(),
  codes: new Map<string, QuestRewardCode>(), claims: new Map<string, QuestClaim>(),
  busy: new Set<string>(), pendingClaims: new Set<string>(), loaded: false, loading: false,
  error: null as unknown, hero: null as QuestHero | null,
  heroFetchedAt: null as number | null, heroTTLMillis: 21_600_000, heroSeenId: null as string | null,
  enrollmentBlockedUntil: null as string | null, suspendedUntil: null as string | null,
  platforms: new Map<string, QuestPlatform>(),
  earned: new Map<string, EarnedDecision>(), bar: null as BarDecision | null, hints: new Map<string, QuestHint[]>(),
}));
export interface QuestHint { type?: string; message: string; connected_account_id?: string; connected_account_type?: string }
type AdIdentifiers = Partial<Record<"ad_id" | "adset_id" | "ad_set_id" | "campaign_id" | "creative_id" | "creative_type", string | number>>;
interface EarnedDecision { deliver: boolean; expires: number }
interface BarDecision {
  questId: string | null; fetchedAt: number; ttl: number;
  data: AdIdentifiers & { decision_id?: string; is_targeted: boolean };
  metadata?: string; trafficMetadata?: string;
}
let revision = 0;
let loading: Promise<void> | null = null;
let heroLoading: Promise<void> | null = null;
let barLoading: Promise<void> | null = null;
interface Decision {
  creative?: { creative_type: number; creative_content: QuestHero; starts_at?: string; ends_at?: string };
  response_ttl_seconds?: number;
  metadata_sealed?: string;
  traffic_metadata_sealed?: string;
}
let seriesDecision: Pick<Decision, "metadata_sealed" | "traffic_metadata_sealed"> | null = null;
const heroRefreshExperiment = murmurhash3("2026-11-quest-home-hero-shared-ad-refresh");
const heroSeenKey = (account: string) => `wailscord-quest-hero-seen:${account}`;
function sharedHeroRefresh(): boolean {
  const bucket = getUserExperimentBucket(heroRefreshExperiment);
  return bucket >= 2 && bucket <= 9;
}
const operations = new Map<string, { kind: string; promise: Promise<unknown> }>();
const statusVersions = new Map<string, number>();

on(["READY", "LOGOUT", "CONNECTION_CLOSED"], () => {
  revision++;
  loading = heroLoading = barLoading = null;
  seriesDecision = null;
  operations.clear();
  statusVersions.clear();
  useQuestStore.setState({ ...useQuestStore.getInitialState(), quests: new Map(), excluded: new Set(), replacements: new Map(), eligible: new Set(), codes: new Map(), claims: new Map(), busy: new Set(), pendingClaims: new Set(), loaded: false, loading: false, error: null, hero: null, enrollmentBlockedUntil: null, suspendedUntil: null, platforms: new Map(), bar: null, hints: new Map(), earned: new Map() });
  const account = getCurrentUserId();
  if (account) useQuestStore.setState({ heroSeenId: readJSON<string | null>(heroSeenKey(account), null) });
});
export interface QuestSession { accountId: string; generation: number; revision: number }
export function questSession(): QuestSession {
  const session = useLurkingStore.getState();
  const accountId = getCurrentUserId();
  if (!accountId || !session.connected || !session.sessionId) throw new DOMException("Connect to Discord to use Quests.", "InvalidStateError");
  return { accountId, generation: session.generation, revision };
}
export function assertQuestSession(started: QuestSession) {
  const current = useLurkingStore.getState();
  if (!current.connected || !current.sessionId || getCurrentUserId() !== started.accountId || current.generation !== started.generation || revision !== started.revision) throw new DOMException("The Discord session changed", "AbortError");
}
function applyStatus(status: QuestStatus, started: QuestSession) {
  assertQuestSession(started);
  if (status.user_id !== started.accountId || !status.quest_id) throw new Error("Discord returned Quest progress for a different account.");
  const state = useQuestStore.getState();
  const quest = state.quests.get(status.quest_id);
  const series = state.hero?.quest_series;
  const reward = series?.reward_config_quest.id === status.quest_id;
  if (!quest && !reward) return;
  if (quest) state.quests.set(quest.id, { ...quest, user_status: status });
  statusVersions.set(status.quest_id, (statusVersions.get(status.quest_id) ?? 0) + 1);
  if (status.claimed_at) state.pendingClaims.delete(status.quest_id);
  if (reward && state.hero) {
    useQuestStore.setState({ hero: { ...state.hero, quest_series: { ...series, reward_config_user_status: status } } });
  } else touch(useQuestStore);
  if (quest && !quest.user_status?.completed_at && status.completed_at) surveyAction("quest_completed", { quest_id: quest.id });
}
on<{ user_status: QuestStatus }>("QUESTS_USER_STATUS_UPDATE", ({ user_status }) => {
  if (!getCurrentUserId() || !useLurkingStore.getState().connected || user_status?.user_id !== getCurrentUserId()) return;
  applyStatus(user_status, questSession());
});

export function questAccess(quest: Quest, action: "enroll" | "progress" | "claim", now = Date.now()): string | null {
  const state = useQuestStore.getState();
  if (state.suspendedUntil && Date.parse(state.suspendedUntil) > now) return "Quests access is temporarily suspended.";
  if (action !== "claim" && (!state.loaded || !state.eligible.has(quest.id) || state.excluded.has(quest.id) || quest.preview)) return "This Quest isn't available to your account.";
  if (action === "enroll" && state.enrollmentBlockedUntil && Date.parse(state.enrollmentBlockedUntil) > now) return "You've done a lot of Quests today. Come back later.";
  if (action === "claim") {
    if (!quest.user_status?.completed_at) return "Complete the Quest before claiming its reward.";
    if (rewardEnded(quest, now)) return "This reward is no longer available.";
  } else {
    if (questEnded(quest, now)) return "This Quest has ended.";
    if (Date.parse(quest.config.starts_at) > now) return "This Quest hasn't started yet.";
    if (action === "progress" && !quest.user_status?.enrolled_at) return "Accept the Quest first.";
  }
  return null;
}
export const ANY_ACTIVITY_ID = "545364944258990091";

export function questActivityId(quest: Quest, task: QuestTask) {
  if (task.type !== "PLAY_ACTIVITY" && task.type !== "ACHIEVEMENT_IN_ACTIVITY") return;
  const status = quest.user_status, session = useLurkingStore.getState();
  if (!session.connected || !session.sessionId || status?.quest_id !== quest.id || status.user_id !== getCurrentUserId() ||
    useQuestStore.getState().quests.get(quest.id) !== quest || quest.config.task_config_v2?.tasks[task.type] !== task || questAccess(quest, "progress")) return;
  const id = task.applications?.[0]?.id;
  if (snowflake(id) && id !== ANY_ACTIVITY_ID) return id;
}

function requireQuest(id: string, action: "enroll" | "progress" | "claim") {
  const quest = useQuestStore.getState().quests.get(id);
  if (!quest) throw new Error("Quest unavailable.");
  const error = questAccess(quest, action);
  if (error) throw new Error(error);
  return quest;
}
export function fetchQuests(): Promise<void> {
  if (loading) return loading;
  const started = questSession();
  const versions = new Map(statusVersions);
  useQuestStore.setState({ loading: true, error: null });
  const request = (async () => {
    try {
      const [current, claimed] = await Promise.all([
        api<QuestList>("GET", "/quests/@me"), api<QuestList>("GET", "/quests/@me/claimed"),
      ]);
      assertQuestSession(started);
      if (!Array.isArray(current.quests) || !Array.isArray(claimed.quests)) throw new Error("Discord didn't return Quest data.");
      const state = useQuestStore.getState();
      const quests = new Map<string, Quest>();
      const available = current.quests.filter((quest) => quest.config.config_version === 2 && (quest.user_status?.claimed_at || (quest.config.rewards_config?.platforms.length ?? 0) > 0));
      for (const quest of [...available, ...claimed.quests]) {
        if (quest.id !== quest.config?.id || quest.user_status && quest.user_status.user_id !== started.accountId) throw new Error("Discord returned invalid Quest data.");
        if (quest.config.config_version !== 2 && !quest.user_status?.claimed_at) continue;
        const existing = quests.get(quest.id) ?? state.quests.get(quest.id);
        const changed = statusVersions.get(quest.id) !== versions.get(quest.id);
        quests.set(quest.id, existing && (changed || existing.config.task_config_v2 && !quest.config.task_config_v2)
          ? { ...existing, user_status: changed ? existing.user_status : quest.user_status } : quest);
        if (quest.user_status?.claimed_at) state.pendingClaims.delete(quest.id);
      }
      useQuestStore.setState({ quests, excluded: new Set(current.excluded_quests?.map((quest) => quest.id) ?? []),
        replacements: new Map(current.excluded_quests?.flatMap(({ id, replacement_id }) => replacement_id ? [[id, replacement_id]] : []) ?? []), eligible: new Set(available.map((quest) => quest.id)),
        loaded: true, enrollmentBlockedUntil: current.quest_enrollment_blocked_until ?? null, suspendedUntil: current.quest_access_suspended_until ?? null });
    } catch (error) {
      assertQuestSession(started);
      useQuestStore.setState({ error });
      throw error;
    } finally {
      if (started.revision === revision) { loading = null; useQuestStore.setState({ loading: false }); }
    }
  })();
  loading = request;
  return request;
}
export async function fetchQuestDetails(id: string): Promise<void> {
  if (!/^\d+$/.test(id) || useQuestStore.getState().quests.has(id)) return;
  const started = questSession();
  const config = await api<QuestConfig>("GET", `/quests/${id}`);
  assertQuestSession(started);
  if (config.id !== id || config.config_version !== 2) throw new Error("Quest unavailable.");
  useQuestStore.getState().quests.set(id, { id, config });
  touch(useQuestStore);
}
export function getActiveQuestHero(now = Date.now()): QuestHero | null {
  const { hero, heroFetchedAt, heroTTLMillis } = useQuestStore.getState();
  if (!hero) return null;
  const end = Date.parse(hero.ends_at ?? "");
  if (!Number.isFinite(end) || now >= end) return null;
  if (sharedHeroRefresh() && (heroFetchedAt == null || heroFetchedAt + heroTTLMillis < now)) return null;
  return hero;
}

export function activeQuestSeries(now = Date.now()) {
  const hero = getActiveQuestHero(now), state = useQuestStore.getState();
  const data = hero?.quest_series, config = data?.reward_config_quest;
  if (!hero?.features?.includes(2) || !hero.quest_ids?.length || !state.loaded || !data || config?.config_version !== 2 ||
      !config.rewards_config?.rewards.length || !/^[1-9]\d*$/.test(hero.id) || !/^[1-9]\d*$/.test(config.id) || Date.parse(hero.starts_at ?? "") > now) return null;
  const user = getCurrentUser(), status = data.reward_config_user_status;
  if (!user || (status && (status.user_id !== user.id || status.quest_id !== config.id))) return null;
  const quests: Quest[] = [];
  const completed = new Set<string>();
  for (const id of hero.quest_ids) {
    const quest = state.quests.get(id);
    if (!quest || quest.preview || state.excluded.has(id) || (!state.eligible.has(id) && !quest.user_status?.claimed_at) || id === config.id) return null;
    quests.push(quest);
    if (quest.user_status?.completed_at) completed.add(id);
  }
  const reward: Quest = { id: config.id, config, user_status: status };
  const needsEmail = config.rewards_config.rewards.some((entry) => entry.type === 4);
  return { hero, quests, completed, reward, verified: !!user.verified || (!needsEmail && !!user.phone),
    claimed: !!status?.claimed_at, complete: completed.size === quests.length,
    suspended: Date.parse(state.suspendedUntil ?? "") > now, expired: rewardEnded(reward, now) };
}
export type QuestSeries = NonNullable<ReturnType<typeof activeQuestSeries>>;

export function markQuestHeroSeen(id: string): void {
  const account = getCurrentUserId(), state = useQuestStore.getState();
  if (!account || state.hero?.id !== id || state.heroSeenId === id) return;
  writeJSON(heroSeenKey(account), id);
  useQuestStore.setState({ heroSeenId: id });
}
export async function fetchQuestHero(refreshPendingClaim = false): Promise<void> {
  const started = questSession(), state = useQuestStore.getState(), now = Date.now();
  if (heroLoading) return heroLoading;
  const rewardId = state.hero?.quest_series?.reward_config_quest.id;
  const refresh = refreshPendingClaim && rewardId && state.pendingClaims.has(rewardId);
  if (sharedHeroRefresh()) {
    if (globalThis.document?.hasFocus() === false || !refresh && state.heroFetchedAt != null && state.heroFetchedAt + state.heroTTLMillis >= now) return;
  } else if (!refresh && state.heroFetchedAt != null && now - state.heroFetchedAt <= 300_000) return;
  const rewardVersion = rewardId && statusVersions.get(rewardId);
  const pending = (async () => {
    const response = await api<{ decisions?: Decision[] }>("GET", "/quests/get-decisions", undefined, { placement: ["3"], num_decisions_requested: ["1"] });
    assertQuestSession(started);
    const decision = response.decisions?.[0], creative = decision?.creative;
    const hero = creative?.creative_type === 2 ? { ...creative.creative_content, starts_at: creative.starts_at, ends_at: creative.ends_at } : null;
    const series = hero?.quest_series;
    if (hero && series) {
      const current = useQuestStore.getState().hero;
      const incoming = series.reward_config_user_status;
      if (!series.reward_config_quest || (incoming && (incoming.user_id !== started.accountId || incoming.quest_id !== series.reward_config_quest.id))) {
        delete hero.quest_series;
      } else if (current?.id === hero.id && rewardId === series.reward_config_quest.id &&
        (statusVersions.get(rewardId) !== rewardVersion || current.quest_series?.reward_config_user_status?.claimed_at && !incoming?.claimed_at)) {
        hero.quest_series = current.quest_series;
      }
      if (hero.quest_series?.reward_config_user_status?.claimed_at) state.pendingClaims.delete(series.reward_config_quest.id);
    }
    seriesDecision = hero?.quest_series ? { metadata_sealed: decision?.metadata_sealed, traffic_metadata_sealed: decision?.traffic_metadata_sealed } : null;
    const ttl = (decision?.response_ttl_seconds ?? 21_600) * 1000;
    const previousSeen = useQuestStore.getState().heroSeenId;
    const seen = previousSeen === hero?.id ? hero?.id ?? null : null;
    if (seen !== previousSeen) writeJSON(heroSeenKey(started.accountId), seen);
    useQuestStore.setState({ hero, heroFetchedAt: now, heroTTLMillis: ttl > 0 && ttl < 21_600_000 ? ttl : 21_600_000, heroSeenId: seen });
  })();
  heroLoading = pending;
  try { await pending; } finally { if (heroLoading === pending) heroLoading = null; }
}
function mutate<T>(id: string, kind: string, work: (started: QuestSession) => Promise<T>): Promise<T> {
  const previous = operations.get(id);
  if (previous) return previous.kind === kind ? previous.promise as Promise<T> : Promise.reject(new Error("A Quest action is already in progress."));
  const started = questSession();
  const state = useQuestStore.getState();
  state.busy.add(id); touch(useQuestStore);
  const operation = work(started).finally(() => {
    if (started.revision === revision) { operations.delete(id); state.busy.delete(id); touch(useQuestStore); }
  });
  operations.set(id, { kind, promise: operation });
  return operation;
}
const enrollmentListeners = new Set<(id: string) => void>();

export function onQuestEnrollment(listener: (id: string) => void) {
  enrollmentListeners.add(listener);
  return () => enrollmentListeners.delete(listener);
}

function actionMetadata(id: string, surface: QuestSurface) {
  const { bar, quests } = useQuestStore.getState();
  const picked = surface === QuestContent.Bar && bar?.questId === id ? bar : null;
  return { ...(picked?.data ?? { is_targeted: false }), metadata_sealed: picked?.metadata ?? null,
    traffic_metadata_sealed: picked?.trafficMetadata ?? quests.get(id)?.traffic_metadata_sealed ?? null };
}

export function enrollQuest(id: string, surface: QuestSurface = QuestContent.Home): Promise<void> {
  return mutate(id, "enroll", async (started) => {
    const quest = requireQuest(id, "enroll");
    if (quest.user_status?.enrolled_at) return;
    const status = await api<QuestStatus>("POST", `/quests/${id}/enroll`, { location: surface, ...actionMetadata(id, surface) },
      undefined, undefined, undefined, () => { assertQuestSession(started); requireQuest(id, "enroll"); });
    assertQuestSession(started);
    if (status.quest_id !== id) throw new Error("Discord returned enrollment for a different Quest.");
    applyStatus(status, started);
    for (const listener of enrollmentListeners) listener(id);
  });
}
export interface QuestHeartbeat { application_id?: string; terminal: boolean; executable_path?: string }
export async function sendQuestHeartbeat(id: string, heartbeat: QuestHeartbeat, playing: () => boolean): Promise<void> {
  const started = questSession();
  const status = await api<QuestStatus>("POST", `/quests/${id}/heartbeat`, heartbeat, undefined, undefined, undefined, () => {
    assertQuestSession(started);
    if (!playing()) throw new DOMException("The game is no longer running", "AbortError");
  });
  if (status.quest_id === id) applyStatus(status, started);
}
export function claimQuest(id: string, platform: number, surface: QuestSurface = QuestContent.Home): Promise<void> {
  return mutate(id, "claim", async (started) => {
    const quest = requireQuest(id, "claim"), state = useQuestStore.getState();
    if (quest.user_status?.claimed_at || state.pendingClaims.has(id)) return;
    const response = await requestInSession<QuestClaim>("POST", `/quests/${id}/claim-reward`, { platform, location: surface, ...actionMetadata(id, surface) },
      undefined, undefined, undefined, () => { assertQuestSession(started); requireQuest(id, "claim"); });
    assertQuestSession(started);
    acceptClaim(id, response, useQuestStore.getState().quests.get(id)?.user_status, started);
  });
}

function acceptClaim(id: string, response: { status: number; body: QuestClaim }, status: QuestStatus | null | undefined, started: QuestSession) {
  const state = useQuestStore.getState();
  if (response.status === 202) {
    if (!status?.claimed_at) { state.pendingClaims.add(id); touch(useQuestStore); }
    return;
  }
  const claim = response.body;
  if (!Array.isArray(claim?.entitlements) || !Array.isArray(claim.errors)) throw new Error("Discord didn't return a reward confirmation. Refresh Quests before trying again.");
  state.claims.set(id, claim);
  if (claim.errors.length) { touch(useQuestStore); throw new Error("Discord couldn't deliver every reward. Refresh Quests before trying again."); }
  if (!claim.claimed_at && !status?.claimed_at) { state.pendingClaims.add(id); touch(useQuestStore); return; }
  for (const entitlement of claim.entitlements) {
    const code = entitlement.tenant_metadata?.quest_rewards?.reward.reward_code;
    if (code && code.quest_id === id && code.user_id === started.accountId) state.codes.set(id, code);
  }
  if (status?.claimed_at) touch(useQuestStore);
  else applyStatus({ user_id: started.accountId, quest_id: id, ...status, claimed_at: claim.claimed_at }, started);
}

export function claimQuestSeries(heroId: string, rewardId: string): Promise<void> {
  return mutate(rewardId, `series:${heroId}`, async (started) => {
    const decision = seriesDecision;
    function current() {
      assertQuestSession(started);
      const series = activeQuestSeries();
      if (!series || !decision || seriesDecision !== decision || series.hero.id !== heroId || series.reward.id !== rewardId) {
        throw new DOMException("The Quest series changed", "AbortError");
      }
      return series;
    }
    if (current().claimed || useQuestStore.getState().pendingClaims.has(rewardId)) return;
    const response = await requestInSession<QuestClaim>("POST", `/quests/creatives/${heroId}/claim-reward`, {
      ad_creative_type: 2, decision_metadata_sealed: decision?.metadata_sealed ?? null, traffic_metadata_sealed: decision?.traffic_metadata_sealed ?? null,
    }, undefined, undefined, undefined, () => {
      assertQuestSession(started);
      const series = current();
      if (series.claimed) throw new DOMException("The Quest series reward was already claimed", "AbortError");
      if (!series.verified || series.suspended || !series.complete || series.expired) throw new Error("This series reward isn't available.");
    });
    assertQuestSession(started);
    acceptClaim(rewardId, response, current().reward.user_status, started);
  });
}
export function selectQuestPlatform(id: string, platform: QuestPlatform | null) {
  const { platforms } = useQuestStore.getState();
  if (platform) platforms.set(id, platform); else platforms.delete(id);
  touch(useQuestStore);
}
export async function fetchEarnedQuests(ids: string[], surface: QuestSurface): Promise<void> {
  const now = Date.now(), { earned } = useQuestStore.getState();
  const missing = ids.filter((id) => (earned.get(`${surface}:${id}`)?.expires ?? 0) < now);
  if (!missing.length) return;
  const started = questSession();
  for (const id of missing) earned.set(`${surface}:${id}`, { deliver: false, expires: now + 30_000 });
  const { quests, response_ttl_seconds: ttl } = await api<{ quests?: Record<string, unknown>; response_ttl_seconds?: number }>("GET", "/quests/earned-decision", undefined,
    { quest_ids: [missing.join(",")], content: [String(surface)] });
  assertQuestSession(started);
  const expires = now + Math.min(Math.max(ttl ?? 21_600, 30), 21_600) * 1000;
  for (const id of missing) earned.set(`${surface}:${id}`, { deliver: quests?.[id] != null, expires });
  touch(useQuestStore);
}
export function dismissQuest(id: string, surface: QuestSurface): Promise<void> {
  return mutate(id, `dismiss:${surface}`, async (started) => {
    const { metadata_sealed: _, ...body } = actionMetadata(id, surface);
    applyStatus(await api<QuestStatus>("POST", `/quests/${id}/dismissible-content/${surface}/dismiss`, body), started);
    if (surface === QuestContent.Bar) surveyAction("quest_dismissed", { quest_id: id });
  });
}

interface AccountPanelDecision {
  creative?: { creative_type: number; creative_content?: { id?: string } } | null; quest?: QuestConfig | null;
  request_id?: string; ad_identifiers?: AdIdentifiers;
  response_ttl_seconds?: number; metadata_sealed?: string; traffic_metadata_sealed?: string;
}
function decisionData({ ad_identifiers: ids, request_id }: AccountPanelDecision): BarDecision["data"] {
  return { ad_id: ids?.ad_id, adset_id: ids?.adset_id, ad_set_id: ids?.ad_set_id, campaign_id: ids?.campaign_id,
    creative_id: ids?.creative_id, creative_type: ids?.creative_type, decision_id: request_id, is_targeted: ids != null };
}
export function fetchBarQuest(): Promise<void> {
  if (barLoading) return barLoading;
  const { bar } = useQuestStore.getState();
  if (bar && Date.now() < bar.fetchedAt + bar.ttl) return Promise.resolve();
  const started = questSession(), fetchedAt = Date.now();
  const request: Promise<void> = Promise.all([
    api<AccountPanelDecision>("GET", "/quests/decision", undefined, { placement: ["1"] }),
    fetchQuests(),
  ]).then(([decision]) => {
    assertQuestSession(started);
    const { creative } = decision;
    const questId = (creative ? creative.creative_type === 1 && creative.creative_content?.id : decision.quest?.id) || null;
    const ttl = (decision.response_ttl_seconds ?? 21_600) * 1000;
    useQuestStore.setState({ bar: { questId, fetchedAt, ttl: ttl > 0 && ttl < 21_600_000 ? ttl : 21_600_000, data: decisionData(decision),
      metadata: decision.metadata_sealed, trafficMetadata: decision.traffic_metadata_sealed } });
  }).finally(() => { if (barLoading === request) barLoading = null; });
  barLoading = request;
  return request;
}
export function fetchQuestRewardCode(id: string): Promise<void> {
  return mutate(id, "code", async (started) => {
    const series = activeQuestSeries();
    if (!useQuestStore.getState().quests.get(id)?.user_status?.claimed_at && !(series?.claimed && series.reward.id === id)) throw new Error("Claim this reward first.");
    const code = await api<QuestRewardCode>("GET", `/quests/${id}/reward-code`);
    assertQuestSession(started);
    if (code.quest_id !== id || code.user_id !== started.accountId) throw new Error("Discord returned a different reward code.");
    useQuestStore.getState().codes.set(id, code); touch(useQuestStore);
  });
}
export function checkQuestPlatform(id: string): Promise<void> {
  return mutate(id, "check", async (started) => {
    const quest = requireQuest(id, "progress");
    if (!questTasks(quest).some((task) => task.type === "ACHIEVEMENT_IN_PLATFORM")) throw new Error("This Quest doesn't use a platform check.");
    const response = await api<{ quest_user_status: QuestStatus }>("POST", `/quests/${id}/in-platform/check`);
    applyStatus(response.quest_user_status, started);
  });
}
export function setQuestConsole(id: string, running: boolean): Promise<void> {
  return mutate(id, "console", async (started) => {
    const quest = requireQuest(id, "progress");
    if (!questTasks(quest).some((task) => task.type === "PLAY_ON_XBOX" || task.type === "PLAY_ON_PLAYSTATION")) throw new Error("This Quest doesn't support console progress.");
    let response: { quest_user_status?: QuestStatus; error_hints_v2?: QuestHint[] } | null;
    try {
      response = await api("POST", `/quests/${id}/console/${running ? "start" : "stop"}`);
    } catch (error) {
      assertQuestSession(started);
      if (!running || !(error instanceof DiscordAPIError)) throw error;
      setQuestHints(id, [{ message: error.status === 429 ? t("Whhv4w") : error.body.message ?? t("xSCvBf") }]);
      return;
    }
    assertQuestSession(started);
    if (response?.quest_user_status) applyStatus(response.quest_user_status, started);
    setQuestHints(id, response?.error_hints_v2 ?? []);
  });
}
export function setQuestHints(id: string, hints: QuestHint[]) {
  const state = useQuestStore.getState();
  if (hints.length) state.hints.set(id, hints); else if (!state.hints.delete(id)) return;
  touch(useQuestStore);
}
export async function reportQuestVideo(id: string, timestamp: number, started: QuestSession): Promise<void> {
  assertQuestSession(started);
  const quest = requireQuest(id, "progress");
  if (quest.user_status?.completed_at) return;
  if (!Number.isFinite(timestamp) || timestamp < 0 || !questTasks(quest).some((task) => task.type === "WATCH_VIDEO")) throw new Error("Invalid Quest video progress.");
  await api("POST", `/quests/${id}/video-progress`, { timestamp });
  assertQuestSession(started);
}
