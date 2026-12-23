import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, ConfirmModal, SearchBar, Select, Spinner, Text } from "@/components/common";
import { PAGE_SIZES, type MemberFilters, type PageSize } from "@/discord/memberSearch";
import { t, tx, useLocale } from "@/i18n";
import { dateFormatter } from "@/i18n/format";
import { PageButtons } from "./PageButtons";
import { can, getGuild, getRole, useUserStore } from "@/stores";
import { openMemberSearch, type MemberPage } from "@/stores/actions/memberSearch";
import { canBulkBan, useBulkBanPending } from "@/stores/actions/bulkBan";
import { canPruneMembers } from "@/stores/actions/prune";
import { useAccess } from "@/stores/channelAccess";
import { onDispatch } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { canSearchMembers, useJoinFilter } from "@/stores/memberSafety";
import { Permissions } from "@/utils/permissions";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ModViewHost } from "../modView/Host";
import { PruneMembers } from "../settings/PruneMembers";
import { BulkBanStatus, SelectionBar, SelectPage } from "./BulkBan";
import { MemberHeaders, SortMembers } from "./MemberFilters";
import { MemberResults } from "./MemberResults";
import "./memberDirectory.css";

interface Props { guildId: string; leaveSettings?: () => void }
interface DirectoryProps extends Props { manager: boolean; showCodes: boolean }

export function Members({ guildId, leaveSettings }: Props) {
  const allowed = useAccess(() => canSearchMembers(guildId));
  const manager = useAccess(() => can(Permissions.MANAGE_GUILD, getGuild(guildId)));
  const hidden = useStreamerMode(hideInstantInvites);
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  const owner = useUserStore((s) => s.authSession);
  const [initial] = useState(owner);
  if (!owner || owner !== initial || generation == null || !allowed) return <Text role="alert">{t("RW4lJz")}</Text>;
  return <Directory key={`${guildId}:${generation}:${manager}:${hidden}`}
    guildId={guildId} manager={manager} showCodes={manager && !hidden} leaveSettings={leaveSettings} />;
}

interface Paging {
  page: number;
  size: PageSize;
  total: number;
  jump: (page: number) => void;
  resize: (size: PageSize) => void;
}
function Pagination({ page, size, total, jump, resize }: Paging) {
  const locale = useLocale();
  const pages = Math.ceil(total / size);
  const label = t("RNDnQ/", { count: total.toLocaleString(locale) });
  return <footer className="memberPages">
    {total <= PAGE_SIZES[0] ? <Text color="text-muted">{tx("GZpwME", { count: total })}</Text> : <div className="memberPageSize">
      <Text color="text-muted">{t("jNwLu2")}</Text>
      <Select aria-label={label} position="top" value={String(size)} options={PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))}
        onChange={(v) => resize(Number(v) as PageSize)} />
      <Text color="text-muted">{label}</Text>
    </div>}
    <PageButtons page={page} pages={pages} jump={jump} visible={7} />
  </footer>;
}

function empty(): MemberFilters {
  return { query: "", roles: [], signals: [] };
}

function useArrivals(guildId: string, since: number, invalidate: () => void) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    setCount(0);
    const arrivals = new Set<string>();
    let timer: ReturnType<typeof setTimeout>;
    const stop = onDispatch(({ t, d }) => {
      if (t !== "GUILD_MEMBER_ADD" && t !== "GUILD_MEMBER_REMOVE" && t !== "GUILD_MEMBER_UPDATE") return;
      const event = d as { guild_id: string; user?: { id: string }; user_id?: string };
      const id = event.user?.id ?? event.user_id;
      if (event.guild_id !== guildId || !id) return;
      if (t === "GUILD_MEMBER_ADD") arrivals.add(id);
      else if (t === "GUILD_MEMBER_REMOVE") arrivals.delete(id);
      setCount(arrivals.size);
      if (t === "GUILD_MEMBER_ADD") return;
      clearTimeout(timer);
      timer = setTimeout(invalidate, 300);
    });
    return () => { stop(); clearTimeout(timer); };
  }, [guildId, since, invalidate]);
  return count;
}

type Result = "indexing" | "error" | MemberPage;
function useResults(guildId: string, filters: MemberFilters, size: PageSize, page: number, showCodes: boolean, debounce: boolean) {
  const valid = useAccess(() => filters.roles.every((id) => !!getRole(guildId, id)));
  const search = useMemo(() => openMemberSearch(guildId, filters, size, showCodes), [guildId, filters, size, showCodes]);
  const [reply, setReply] = useState<{ search: typeof search; page: number; result: Result }>();
  useLayoutEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const publish = (result: Result) => { if (!signal.aborted) setReply({ search, page, result }); };
    const load = () => void search(page, signal, () => publish("indexing")).then(publish, () => publish("error"));
    const timer = debounce && !page ? setTimeout(load, 300) : undefined;
    if (timer === undefined) load();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search, valid, page, debounce]);
  return { valid, result: valid && reply?.search === search && page === reply.page ? reply.result : undefined };
}

function SearchStatus({ valid, result, retry }: { valid: boolean; result: Result | undefined; retry(): void }) {
  if (valid && typeof result === "object" && result.rows.length) return null;
  return <div className="memberSearchStatus" role="status">
    {!valid ? t("dRcLA2") : !result ? <Spinner type="spinningCircle" aria-label={t("ZTNur7")} /> : result === "indexing" ? t("AXPbZr") :
      result === "error" ? <>{t("O1iRT8")}<Button size="small" variant="secondary" onClick={retry}>{t("hxmQ/e")}</Button></> : t("wdyR52")}
  </div>;
}

function Directory({ guildId, manager, showCodes, leaveSettings }: DirectoryProps) {
  const [filters, setFilters] = useState(empty);
  const picked = useJoinFilter(({ request }) => request?.guildId === guildId ? request : undefined);
  const [debounce, setDebounce] = useState(false);
  const [size, setSize] = useState<PageSize>(12);
  const [page, setPage] = useState(0);
  const [prune, setPrune] = useState(false);
  const [searchText, setSearchText] = useState("");
  const allowed = useAccess(() => canPruneMembers(guildId));
  const selectable = useAccess(() => canBulkBan(guildId));
  const banning = useBulkBanPending(guildId);
  const { valid, result } = useResults(guildId, filters, size, page, showCodes, debounce);
  const [since, setSince] = useState(Date.now);
  const refresh = useCallback(() => {
    setDebounce(false);
    setPage(0);
    setFilters((prior) => ({ ...prior }));
  }, []);
  const newMembers = useArrivals(guildId, since, refresh);
  const [confirm, setConfirm] = useState(false);
  const table = useRef<HTMLDivElement>(null);
  const dates = dateFormatter(useLocale(), "member-arrivals", { hour: "numeric", minute: "2-digit" });
  const active = !!(filters.query || filters.roles.length || filters.signals.length || filters.source || filters.invite ||
    filters.created || filters.joined || filters.sort);
  const update = (patch: Partial<MemberFilters>) => {
    setDebounce(!!(patch.query || patch.invite));
    setPage(0);
    setFilters({ ...filters, ...patch });
  };
  useEffect(() => {
    if (!picked) return;
    useJoinFilter.setState({ request: undefined });
    setDebounce(false);
    setPage(0);
    setFilters((prior) => ({ ...prior, source: picked.invite ? undefined : picked.source, invite: picked.invite }));
  }, [picked]);
  const reset = () => {
    setSince(Date.now());
    setConfirm(false);
    setDebounce(false);
    setFilters(empty());
    setSearchText("");
    setPage(0);
  };
  const jump = (next: number) => {
    if (page === next) return;
    table.current?.scrollIntoView({ block: "start" });
    setDebounce(false);
    setPage(next);
  };
  return <><section ref={table} className="memberResults" aria-label={t("oclz3Z")}>
    <header className="memberSearchHeader">
      <Text variant="body-md/medium">{t(active ? "BUqwK8" : "y12ALM")}</Text>
      {active && <Button variant="link" size="small" onClick={reset}>{t("5qNmsU")}</Button>}
      <SearchBar query={searchText} onChange={(text) => {
        setSearchText(text);
        if (filters.query !== text.trim()) update({ query: text.trim() });
      }} placeholder={t("NVoAM+")} />
      <SortMembers filters={filters} update={update} />
      {allowed && <Button size="small" variant="critical-secondary" aria-label={t("zbyz7p")} onClick={() => setPrune(true)}>{t("2mIlKQ")}</Button>}
    </header>
    {!!newMembers && <button className="memberArrivals" type="button" onClick={() => active ? setConfirm(true) : reset()}>
      {t("/i5uJ1", { count: newMembers, date: dates.format(since) })}<strong>{t("rkyOzK")}</strong>
    </button>}
    <BulkBanStatus guildId={guildId} pending={banning} />
    <div data-updating={banning || undefined} className="memberResultsScroll scroller-base scroller-thin">
      <table className="memberResultsTable" aria-busy={valid && !result}>
        <MemberHeaders guildId={guildId} filters={filters} update={update} manager={manager} showCodes={showCodes}
          select={selectable && <SelectPage guildId={guildId} rows={typeof result === "object" ? result.rows : []} />} />
        {typeof result === "object" && !!result.rows.length && <MemberResults guildId={guildId} manager={manager} showCodes={showCodes} rows={result.rows} sort={filters.sort} selectable={selectable}
          onFilter={(source, invite) => update(invite ? { invite, source: undefined } : { source, invite: undefined })} />}
      </table>
    </div>
    <SearchStatus valid={valid} result={result} retry={() => update({})} />
    {typeof result === "object" && <Pagination page={page} size={size} total={result.total} jump={jump} resize={(n) => { setSize(n); jump(0); }} />}
    {selectable && !banning && <SelectionBar guildId={guildId} />}
    {prune && <PruneMembers guildId={guildId} close={() => setPrune(false)} />}
    {confirm && <ConfirmModal title={t("5yTUuc")} confirmText={t("TyCVIq")} onClose={() => setConfirm(false)} onConfirm={reset}>{t("dRhrXh")}</ConfirmModal>}
  </section>{leaveSettings && <ModViewHost guildId={guildId} leaveSettings={leaveSettings} />}</>;
}
