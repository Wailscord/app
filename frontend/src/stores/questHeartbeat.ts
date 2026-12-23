import { AppService } from "@/platform/native";
import type { RecognizedGame } from "@/platform/types";
import type { Quest } from "@/views/quests/data";
import { Feature, hasFeature } from "@/views/quests/state";
import { useMainActivityStore } from "./actions/mainActivity";
import { loadApplication } from "./applications";
import { defineStore } from "./core";
import { useEmbeddedActivitiesStore } from "./embeddedActivities";
import { useLurkingStore } from "./lurking";
import { ANY_ACTIVITY_ID, questAccess, sendQuestHeartbeat, useQuestStore } from "./quests";
import { getCurrentUserId } from "./user";

type Kind = "PLAY_ON_DESKTOP" | "PLAY_ACTIVITY";
interface Target { application_id: string; executable_path?: string }
type Timer = ReturnType<typeof setTimeout>;
interface Beat { questId: string; kind: Kind; timer?: Timer }

const MINUTE = 60_000, GAME_POLL = 5_000;
export const useQuestGames = defineStore(() => ({ v: 0, checked: false, registered: new Set<string>() }));

let run = 0;
let poll: Timer | undefined;
const beats = new Map<string, Beat>();
const linkedGames = new Map<string, Promise<ReadonlySet<string>>>();
const beatKey = (questId: string, kind: Kind) => `${kind}:${questId}`;
const manualStart = (quest: Quest) => hasFeature(quest, Feature.ManualStart);

const inProgress = (quest: Quest | undefined): quest is Quest => !!quest && !quest.user_status?.completed_at && questAccess(quest, "progress") === null;
const questsWith = (kind: Kind) => [...useQuestStore.getState().quests.values()].filter((quest) => inProgress(quest) && quest.config.task_config_v2?.tasks[kind]);
const connected = () => { const { connected, sessionId } = useLurkingStore.getState(); return connected && !!sessionId; };

function gameIds(applicationId: string) {
  let ids = linkedGames.get(applicationId);
  if (!ids) {
    ids = loadApplication(applicationId).then((app) => new Set([applicationId, ...(app.linked_games ?? []).map(({ id }) => id)]), () => new Set([applicationId]));
    linkedGames.set(applicationId, ids);
  }
  return ids;
}

async function matchGame(quest: Quest, games: RecognizedGame[]) {
  let known: string | undefined;
  for (const { id } of quest.config.task_config_v2?.tasks.PLAY_ON_DESKTOP?.applications ?? []) {
    const ids = games.some(({ gameId }) => gameId === id) ? new Set([id]) : await gameIds(id);
    for (const { gameId, path } of games) {
      if (!ids.has(gameId)) continue;
      if (path) return { application_id: id, executable_path: path };
      known = id;
    }
  }
  return known ? { application_id: known } : undefined;
}

async function playedGames() {
  const targets = new Map<string, Target>(), quests = questsWith("PLAY_ON_DESKTOP"), started = run;
  if (!quests.length) return targets;
  const account = getCurrentUserId();
  if (!account) return targets;
  const games = await AppService.recognizedGames(account).catch(() => []);
  const registered = new Set<string>();
  if (games.length) for (const quest of quests) {
    const match = await matchGame(quest, games);
    if (match) registered.add(quest.id);
    if (match?.executable_path) targets.set(quest.id, match);
  }
  if (started !== run) return new Map<string, Target>();
  const previous = useQuestGames.getState();
  if (!previous.checked || registered.size !== previous.registered.size || [...registered].some((id) => !previous.registered.has(id))) useQuestGames.setState({ checked: true, registered });
  return targets;
}

function playedActivities() {
  const { launch, ready } = useMainActivityStore.getState(), open = new Set<string>();
  if (launch && ready) open.add(launch.applicationId);
  for (const { instance } of useEmbeddedActivitiesStore.getState().connected.values()) open.add(instance.application_id);
  const targets = new Map<string, Target>();
  if (open.size) for (const quest of questsWith("PLAY_ACTIVITY")) {
    const id = quest.config.task_config_v2?.tasks.PLAY_ACTIVITY?.applications?.at(0)?.id;
    if (id && (id === ANY_ACTIVITY_ID || open.has(id))) targets.set(quest.id, { application_id: id });
  }
  return targets;
}

const played = async (kind: Kind) => !connected() ? new Map<string, Target>() : kind === "PLAY_ACTIVITY" ? playedActivities() : playedGames();

function nextBeat(questId: string, kind: Kind) {
  const quest = useQuestStore.getState().quests.get(questId), task = quest?.config.task_config_v2?.tasks[kind];
  if (!quest || !task) return MINUTE;
  const left = Math.max(0, task.target - (quest.user_status?.progress?.[task.event_name ?? kind]?.value ?? 0)) * 1000;
  return left <= MINUTE ? left + 1000 : MINUTE;
}

async function beat(entry: Beat) {
  const target = (await played(entry.kind)).get(entry.questId), current = () => beats.get(beatKey(entry.questId, entry.kind)) === entry;
  if (!current()) return;
  if (!target) return end(entry);
  void sendQuestHeartbeat(entry.questId, { application_id: target.application_id, terminal: false, executable_path: target.executable_path },
    () => current() && inProgress(useQuestStore.getState().quests.get(entry.questId))).catch(() => undefined);
  entry.timer = setTimeout(() => void beat(entry), nextBeat(entry.questId, entry.kind));
}

function end(entry: Beat) {
  clearTimeout(entry.timer);
  beats.delete(beatKey(entry.questId, entry.kind));
  const unfinished = () => inProgress(useQuestStore.getState().quests.get(entry.questId));
  if (connected() && unfinished()) void sendQuestHeartbeat(entry.questId, { terminal: true }, unfinished).catch(() => undefined);
}

async function sync(kind: Kind, mayBegin: (quest: Quest) => boolean = () => true) {
  const started = run, targets = await played(kind);
  if (started !== run) return;
  for (const entry of [...beats.values()]) if (entry.kind === kind && !targets.has(entry.questId)) end(entry);
  for (const questId of targets.keys()) {
    const quest = useQuestStore.getState().quests.get(questId), key = beatKey(questId, kind);
    if (!quest || beats.has(key) || !mayBegin(quest)) continue;
    const entry: Beat = { questId, kind };
    beats.set(key, entry);
    void beat(entry);
  }
}

export const startQuestTimer = (questId: string) => sync("PLAY_ACTIVITY", (quest) => quest.id === questId && manualStart(quest));

export function checkQuestGames() {
  return sync("PLAY_ON_DESKTOP");
}

function stop() {
  run++;
  for (const { timer } of beats.values()) clearTimeout(timer);
  beats.clear();
  linkedGames.clear();
  clearInterval(poll);
  poll = undefined;
  if (useQuestGames.getState().checked) useQuestGames.setState({ checked: false, registered: new Set() });
}

function refresh() {
  if (!connected()) return stop();
  void sync("PLAY_ACTIVITY", (quest) => !manualStart(quest));
  const wanted = questsWith("PLAY_ON_DESKTOP").length > 0;
  if (wanted && poll === undefined) {
    poll = setInterval(() => void checkQuestGames(), GAME_POLL);
    void checkQuestGames();
  } else if (!wanted && poll !== undefined) {
    clearInterval(poll);
    poll = undefined;
    void checkQuestGames();
  }
}

export function installQuestHeartbeats() {
  let generation = useLurkingStore.getState().generation;
  const unsubscribe = [
    useLurkingStore.subscribe((state) => {
      if (state.generation !== generation) stop();
      generation = state.generation;
      refresh();
    }),
    ...[useQuestStore, useMainActivityStore, useEmbeddedActivitiesStore].map((store) => store.subscribe(refresh)),
  ];
  refresh();
  return () => { for (const off of unsubscribe) off(); stop(); };
}
