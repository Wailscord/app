import { useCallback, useEffect, useRef, useState } from "react";
import { fetchAuditLog, type AuditFilter, type AuditPage } from "@/stores/actions/moderation";
import { groupEntries, type AuditLog } from "./records";
import type { AuditContext } from "./resolve";

interface State {
  logs: AuditLog[];
  context: AuditContext;
  status: "loading" | "ready" | "error";
  cursor?: string;
  loadingNext: boolean;
  automatic: number;
}

const empty = (guildId: string): State => ({
  logs: [], context: { guildId, users: new Map(), names: new Map(), deleted: new Map() }, status: "loading", loadingNext: false, automatic: 0,
});

function append(state: State, page: AuditPage): State {
  const { guildId, users, names, deleted: known } = state.context;
  const deleted = new Map(known);
  const logs = [...state.logs, ...groupEntries(page.entries, deleted)];
  const context = { guildId, users: new Map([...users, ...page.users]), names: new Map([...names, ...page.names]), deleted };
  return { ...state, logs, context, status: "ready", loadingNext: false, cursor: page.more ? page.entries.at(-1)?.id : undefined };
}

export function useAuditLog(guildId: string) {
  const [filter, setFilter] = useState<AuditFilter>({});
  const [state, setState] = useState(() => empty(guildId));
  const request = useRef(0);
  const busy = state.status === "loading" || state.loadingNext;

  useEffect(() => {
    const id = ++request.current;
    setState(empty(guildId));
    fetchAuditLog(guildId, filter).then((page) => {
      if (id === request.current) setState((current) => append(current, page));
    }, () => {
      if (id === request.current) setState((current) => ({ ...current, status: "error" }));
    });
    return () => { request.current++; };
  }, [guildId, filter]);

  const { cursor } = state;
  const loadNext = useCallback((automatic = false) => {
    if (busy || !cursor) return;
    const id = request.current;
    setState((current) => ({ ...current, loadingNext: true, automatic: current.automatic + Number(automatic) }));
    fetchAuditLog(guildId, filter, cursor).then((page) => {
      if (id === request.current) setState((current) => append(current, page));
    }, (error: unknown) => {
      console.warn("[audit log] Could not load older entries", error);
      if (id === request.current) setState((current) => ({ ...current, loadingNext: false }));
    });
  }, [busy, cursor, guildId, filter]);

  return { ...state, filter, setFilter: (patch: AuditFilter) => { if (!busy) setFilter({ ...filter, ...patch }); }, loadNext, more: !!cursor };
}
