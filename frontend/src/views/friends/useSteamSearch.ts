import { useEffect, useEffectEvent, useRef, useState } from "react";
import { DiscordAPIError } from "@/stores/actions/messages";
import { connectSteam, findSteamFriends, prepareSteamSearch, savedSteamFriends, steamAccounts, steamSession,
  type SteamAccount, type SteamMatches, type SteamSuggestion } from "@/stores/actions/steamFriends";
import { onDispatch } from "@/stores/dispatcher";

export function openSteamSearch(accounts: SteamAccount[]) {
  const controller = new AbortController();
  return { accounts, session: steamSession(controller.signal), abort: () => controller.abort() };
}
export type SteamSearch = ReturnType<typeof openSteamSearch>;
type Status = "intro" | "linking" | "link_failed" | "saved" | "saved_failed" | "results" | "synced" | "zero" |
  "loading" | "private" | "rate_limited" | "settings_failed" | "error" | "exhausted";
interface Outcome { status: Status; account?: SteamAccount; details?: SteamMatches }

async function runSearch(session: SteamSearch["session"], account: SteamAccount, consent: { sync: boolean; display: boolean }): Promise<Outcome> {
  let current: SteamAccount;
  try {
    current = await prepareSteamSearch(session, account, consent);
  } catch { return { status: "settings_failed" }; }
  try {
    const result = await findSteamFriends(session, current);
    if (result.status === "ok") return { status: "saved", account: current, details: result.details };
    return { status: result.status === "private" ? "private" : "intro", account: current };
  } catch (error) {
    return { status: error instanceof DiscordAPIError && error.status === 429 ? "rate_limited" : "error", account: current };
  }
}

const sameAccounts = (a: SteamAccount[], b: SteamAccount[]) => a.length === b.length &&
  a.every((account, i) => account.id === b[i].id && account.name === b[i].name && account.verified === b[i].verified);

function useSteamEvents(start: () => void, refresh: () => void, suggestionsChanged: () => void) {
  const onStart = useEffectEvent(start), onRefresh = useEffectEvent(refresh), onSuggestions = useEffectEvent(suggestionsChanged);
  useEffect(() => {
    const focus = () => onRefresh();
    onStart();
    const off = onDispatch(({ t }) => {
      if (t === "USER_CONNECTIONS_UPDATE") onRefresh();
      if (t === "FRIEND_SUGGESTION_CREATE" || t === "FRIEND_SUGGESTION_DELETE") onSuggestions();
    });
    window.addEventListener("focus", focus);
    return () => { off(); window.removeEventListener("focus", focus); };
  }, []);
}

export function useSteamSearch({ accounts: initial, session }: SteamSearch, close: () => void) {
  const [accounts, setAccounts] = useState(initial);
  const account = accounts[0];
  const [status, setStatus] = useState<Status>(account ? "saved" : "intro");
  const [rows, setRows] = useState<SteamSuggestion[]>([]);
  const [consent, setConsent] = useState({ sync: false, display: false });
  const failures = useRef(0);
  const details = useRef<SteamMatches>(undefined);
  const revision = useRef(0);
  const retained = useRef(false);
  const active = (id: number) => !session.signal.aborted && id === revision.current;

  function adopt(list: SteamAccount[], matches?: SteamMatches) {
    setAccounts(list);
    setConsent({ sync: false, display: false });
    details.current = matches;
  }

  async function load(current = account) {
    const id = ++revision.current;
    setStatus("saved");
    try {
      const suggestions = await savedSteamFriends(session, current, details.current);
      if (!active(id)) return;
      setRows(suggestions);
      setStatus(suggestions.length ? "results" : details.current && current.visibility === 1 && current.friend_sync ? "zero" : "synced");
    } catch { if (active(id)) setStatus("saved_failed"); }
  }

  async function link() {
    const id = ++revision.current;
    setStatus("linking");
    try {
      const linked = await connectSteam(session, accounts, account?.id);
      if (!active(id)) return;
      adopt(linked);
      await load(linked[0]);
    } catch { if (active(id)) setStatus("link_failed"); }
  }

  async function search() {
    if (accounts.length !== 1 || !account.verified || (!account.friend_sync && !consent.sync)) return;
    const id = ++revision.current;
    setStatus("loading");
    const outcome = await runSearch(session, account, consent);
    if (!active(id)) return;
    if (outcome.account) adopt([outcome.account], outcome.details);
    if (outcome.details) failures.current = 0;
    if (outcome.status === "saved") await load(outcome.account);
    else setStatus(outcome.status === "error" && ++failures.current > 3 ? "exhausted" : outcome.status);
  }

  async function refresh() {
    if (status === "linking") return;
    const id = revision.current;
    try {
      const current = await steamAccounts(session);
      if (!active(id)) return;
      if (!sameAccounts(current, accounts)) close();
      else if (status !== "loading") setAccounts(current);
    } catch (error) {
      if (!(error instanceof DiscordAPIError) && active(id)) close();
    }
  }

  useSteamEvents(() => { if (account) void load(); }, () => void refresh(), () => {
    if (!retained.current && (status === "results" || status === "synced" || status === "zero")) void load();
  });
  return { status, account, rows, consent, setConsent, single: accounts.length === 1, link, search,
    retryRead: () => load(), retain: () => { retained.current = true; },
    review: () => { retained.current = false; setStatus("synced"); } };
}
