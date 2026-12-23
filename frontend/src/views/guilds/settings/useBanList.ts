import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import type { User } from "@/discord/types";
import { t } from "@/i18n";
import { banSearch, fetchGuildBans, searchGuildBans, validUser, type GuildBan } from "@/stores/actions/moderation";
import { onDispatch } from "@/stores/dispatcher";

const pageSize = 100;
type Request = { search: ReturnType<typeof banSearch> } | { after?: string };

export class BanIndex {
  readonly users = new Map<string, GuildBan>();
  next?: string;
  private changed = new Set<string>();

  begin() { this.changed.clear(); }

  update(user: User, added: boolean) {
    this.changed.add(user.id);
    if (added) this.users.set(user.id, { user, reason: null });
    else this.users.delete(user.id);
  }

  merge(rows: GuildBan[]) {
    for (const ban of rows) if (!this.changed.has(ban.user.id)) this.users.set(ban.user.id, ban);
  }
}

export function useBanList(guildId: string) {
  const [index] = useState(() => new BanIndex());
  const [revision, refresh] = useReducer((n) => n + 1, 0);
  const [request, load] = useState<Request | null>({});
  const [search, setSearch] = useState<ReturnType<typeof banSearch>>();
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => onDispatch(({ t, d }) => {
    if (t !== "GUILD_BAN_ADD" && t !== "GUILD_BAN_REMOVE") return;
    const event = d as { guild_id: string; user: User };
    if (event.guild_id !== guildId || !validUser(event.user)) return;
    index.update(event.user, t === "GUILD_BAN_ADD");
    refresh();
  }), [guildId, index]);

  useEffect(() => {
    if (!request) return;
    let active = true;
    index.begin();
    setError("");
    setLoading(true);
    async function read(request: Request) {
      if ("search" in request) {
        const rows = await searchGuildBans(guildId, request.search);
        if (active) index.merge(rows);
      } else {
        const batch = await fetchGuildBans(guildId, request.after);
        if (active) {
          index.merge(batch.rows);
          index.next = batch.next;
        }
      }
    }
    void read(request).catch((e: unknown) => {
      if (active) setError(e instanceof Error ? e.message : t("4sILBU"));
    }).finally(() => {
      if (active) { refresh(); setLoading(false); }
    });
    return () => { active = false; };
  }, [guildId, index, request]);

  const results = useMemo(() => {
    const rows = Array.from(index.users.values());
    return search ? rows.filter(search.matches) : rows;
  }, [index, revision, search]);
  const loaded = Math.ceil(results.length / pageSize);
  const next = search ? undefined : index.next;
  const pages = loaded + Number(!!next);
  const position = Math.max(0, Math.min(page, pages - 1));
  const jump = (n: number) => {
    setPage(n);
    scroller.current?.scrollTo({ top: 0 });
    if (next && n >= loaded - 1 && !loading) load({ after: next });
  };
  function filter(text: string) {
    const query = text.trim() ? banSearch(text) : undefined;
    setSearch(query);
    setPage(0);
    scroller.current?.scrollTo({ top: 0 });
    if (query) load({ search: query });
    else if (request && "search" in request) {
      load(null);
      setLoading(false);
      setError("");
    }
  }
  function removed(ban: GuildBan) {
    if (index.users.get(ban.user.id) !== ban) return;
    index.update(ban.user, false);
    refresh();
  }
  return { rows: results.slice(position * pageSize, (position + 1) * pageSize), pages, position, jump, filter, loading, error,
    scroller, retry: () => { if (request) load({ ...request }); }, removed,
    current: (ban: GuildBan) => mounted.current && index.users.get(ban.user.id) === ban };
}
