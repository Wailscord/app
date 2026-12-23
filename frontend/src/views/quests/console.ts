import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { ConnectedAccount } from "@/discord/connections";
import { t, tx, type MessageKey } from "@/i18n";
import { fetchConnections, openConnectionAuthorization } from "@/stores/actions/connections";
import { defineStore } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { assertQuestSession, questSession, setQuestConsole, setQuestHints, useQuestStore, type QuestHint } from "@/stores/quests";
import { openAlert } from "@/views/menus/alert";
import { questConsoleProvider, questTaskRunning, questTasks, type Quest } from "./data";
import { helpArticle } from "./instructions";

export type ConsoleProvider = "xbox" | "playstation";
const useConsoleAccounts = defineStore(() => ({ v: 0, accounts: null as ConnectedAccount[] | null }));
let pending: Promise<void> | null = null;
on(["READY", "LOGOUT", "CONNECTION_CLOSED"], () => { pending = null; useConsoleAccounts.setState({ accounts: null }); });
on("USER_CONNECTIONS_UPDATE", () => { if (useConsoleAccounts.getState().accounts) void loadConsoleAccounts(true).catch(() => undefined); });

export function loadConsoleAccounts(force = false): Promise<void> {
  if (pending) return pending;
  if (!force && useConsoleAccounts.getState().accounts) return Promise.resolve();
  const started = questSession();
  const request: Promise<void> = fetchConnections().then((accounts) => {
    assertQuestSession(started);
    useConsoleAccounts.setState({ accounts: accounts.filter((account) => account.type === "xbox" || account.type === "playstation") });
    dropReconnectHints();
  }).finally(() => { if (pending === request) pending = null; });
  pending = request;
  return request;
}
function dropReconnectHints() {
  for (const [id, hints] of useQuestStore.getState().hints) {
    const left = hints.filter((hint) => hint.type !== "expired_credential");
    if (left.length !== hints.length) setQuestHints(id, left);
  }
}

export async function connectConsole(provider: ConsoleProvider) {
  try {
    const started = questSession();
    await openConnectionAuthorization(provider);
    assertQuestSession(started);
    await loadConsoleAccounts(true);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) openAlert({ title: t("R0RpRX"), body: error instanceof Error ? error.message : t("xSCvBf") });
  }
}
export const hintProvider = (hint: QuestHint): ConsoleProvider => hint.connected_account_type === "xbox" ? "xbox" : "playstation";
export const reconnectKey = (hint: QuestHint): MessageKey => hintProvider(hint) === "xbox" ? "mytEv+" : "iDiwby";

const none: QuestHint[] = [];
export function useConsoleQuest(quest: Quest) {
  const ready = useLurkingStore((state) => state.connected && !!state.sessionId);
  const accounts = useConsoleAccounts((state) => state.accounts), hints = useQuestStore((state) => state.hints.get(quest.id) ?? none);
  const [starting, setStarting] = useState(false);
  const tasks = questTasks(quest), supported = tasks.map(questConsoleProvider).filter((provider) => provider != null);
  const needed = supported.length > 0;
  useEffect(() => { if (ready && needed) void loadConsoleAccounts().catch(() => undefined); }, [ready, needed]);
  const start = useCallback(async () => {
    if (useQuestStore.getState().busy.has(quest.id)) return;
    setStarting(true);
    try { await setQuestConsole(quest.id, true); }
    catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setQuestHints(quest.id, [{ message: error instanceof Error ? error.message : t("xSCvBf") }]);
    } finally { setStarting(false); }
  }, [quest.id]);
  const linked = new Set((accounts ?? []).filter((account) => !account.revoked).map((account) => account.type as ConsoleProvider));
  const xbox = helpArticle("360003953831#h_01J1TYJ22SN8Q4YND06JAGPA57"), playstation = helpArticle("4419534960919#h_01J1TXNAT4RFSX9R7HQ30MHFCC");
  const howTo: ReactNode = linked.size === 1 ? tx("HVS7nh", { helpdeskArticle: linked.has("playstation") ? playstation : xbox })
    : tx("beN4DG", { psHelpdeskArticle: playstation, xboxHelpdeskArticle: xbox });
  return { supported, accounts, linked, hints, starting, start, howTo, running: tasks.some((task) => questConsoleProvider(task) != null && questTaskRunning(quest, task)) };
}
