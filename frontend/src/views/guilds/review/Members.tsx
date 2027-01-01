import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, ConfirmModal, SearchBar, Select, Text, Tooltip, cx } from "@/components/common";
import { PAGE_SIZES, type MemberFilters, type PageSize } from "@/discord/memberSearch";
import type { Member, User } from "@/discord/types";
import { t, tx, useLocale } from "@/i18n";
import { PageButtons } from "./PageButtons";
import { can, getGuild, getRole, useUserStore } from "@/stores";
import { openMemberSearch, type MemberPage } from "@/stores/actions/memberSearch";
import { useBulkBanPending } from "@/stores/actions/bulkBan";
import { useBulkAccess } from "@/stores/actions/bulkModeration";
import { subscribeMemberUpdates } from "@/stores/actions/members";
import { canPruneMembers } from "@/stores/actions/prune";
import { useAccess } from "@/stores/channelAccess";
import { onDispatch } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { canSearchMembers, useJoinFilter } from "@/stores/memberSafety";
import { formatDate } from "@/utils/dates";
import { Permissions } from "@/utils/permissions";
import { UserIcon } from "@/icons";
import { openModal } from "@/views/menus/shared";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ModViewHost } from "../modView/Host";
import { PruneMembers } from "../settings/PruneMembers";
import { BulkBanStatus, SelectPage } from "./BulkBan";
import { MemberHeaders, SortMembers } from "./MemberFilters";
import { MemberResults } from "./MemberResults";
import { NoMembers } from "./NoMembers";
import { SelectByList } from "./SelectByList";
import { SelectionBar } from "./SelectionBar";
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
  loading: boolean;
  jump: (page: number) => void;
  resize: (size: PageSize) => void;
}
function Pagination({ page, size, total, loading, jump, resize }: Paging) {
  const locale = useLocale();
  const label = t("RNDnQ/", { count: loading ? "..." : total.toLocaleString(locale) });
  const text = <Text color="text-muted">{label}</Text>;
  return <footer className="memberPages">
    <div className="memberPageSize">{total <= PAGE_SIZES[0] ? <Text color="text-muted">{tx("GZpwME", { count: total })}</Text> : <>
      <Text color="text-muted">{t("jNwLu2")}</Text>
      <div className="memberPageSelect"><Select aria-label={label} position="top" value={String(size)} options={PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))}
        onChange={(value) => resize(PAGE_SIZES.find((n) => String(n) === value) ?? size)} /></div>
      {loading ? <Tooltip text={t("ZTNur7")}>{text}</Tooltip> : text}
    </>}</div>
    {(total > size || loading) && <PageButtons className="memberPageButtons" compact page={page} pages={Math.ceil(total / size)} jump={jump} visible={7} />}
  </footer>;
}

function empty(): MemberFilters {
  return { query: "", roles: [], signals: [] };
}

const narrowed = ({ query, roles, signals, source, invite, created, joined }: MemberFilters) =>
  !!(query || roles.length || signals.length || source || invite || created || joined);

function useArrivals(guildId: string, since: number) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    setCount(0);
    const arrivals = new Set<string>();
    return onDispatch(({ t, d }) => {
      if (t !== "GUILD_MEMBER_ADD" && t !== "GUILD_MEMBER_REMOVE") return;
      const { guild_id, user } = d as { guild_id: string; user: User };
      if (guild_id !== guildId) return;
      if (t === "GUILD_MEMBER_ADD") arrivals.add(user.id);
      else arrivals.delete(user.id);
      setCount(arrivals.size);
    });
  }, [guildId, since]);
  return count;
}

type Result = "indexing" | "error" | MemberPage;
interface Search { guildId: string; filters: MemberFilters; size: PageSize; page: number; showCodes: boolean; debounce: boolean; refresh: () => void }
function useResults({ guildId, filters, size, page, showCodes, debounce, refresh }: Search) {
  const valid = useAccess(() => filters.roles.every((id) => !!getRole(guildId, id)));
  const search = useMemo(() => openMemberSearch(guildId, filters, size, showCodes), [guildId, filters, size, showCodes]);
  const [reply, setReply] = useState<{ search: typeof search; page: number; result: Result }>();
  const [last, setLast] = useState<MemberPage>();
  const [revision, setRevision] = useState(0);
  useLayoutEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const publish = (result: Result) => {
      if (signal.aborted) return;
      setReply({ search, page, result });
      if (typeof result === "object") setLast(result);
    };
    const load = () => void search(page, signal, () => publish("indexing")).then(publish, () => publish("error"));
    const timer = debounce && !page ? setTimeout(load, 300) : undefined;
    if (timer === undefined) load();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search, valid, page, debounce, revision]);
  useEffect(() => onDispatch(({ t, d }) => {
    if (t !== "GUILD_MEMBER_UPDATE" && t !== "GUILD_MEMBER_REMOVE") return;
    const { guild_id, ...member } = d as Member & { guild_id: string; user: User };
    if (guild_id !== guildId || !search.update(member.user.id, t === "GUILD_MEMBER_UPDATE" ? member : undefined)) return;
    if (t === "GUILD_MEMBER_UPDATE" && narrowed(filters)) refresh();
    else setRevision((value) => value + 1);
  }), [guildId, search, filters, refresh]);
  const result = valid && reply?.search === search && page === reply.page ? reply.result : undefined;
  return { valid, result, loading: valid && !result, last };
}

function SearchStatus({ valid, result, retry }: { valid: boolean; result: Result | undefined; retry(): void }) {
  return <tbody><tr><td colSpan={99}><div className="memberSearchStatus" role="status">
    {valid && typeof result === "object" && <NoMembers />}
    <Text color="text-muted">{!valid ? t("dRcLA2") : result === "indexing" ? t("AXPbZr") : result === "error" ? t("O1iRT8") : t("wdyR52")}</Text>
    {result === "error" && <Button size="small" variant="secondary" onClick={retry}>{t("hxmQ/e")}</Button>}
  </div></td></tr></tbody>;
}

function NewMembers({ count, since, columns, show }: { count: number; since: number; columns: number; show(): void }) {
  const locale = useLocale();
  return <tr className="memberArrivals" onClick={show}>
    <td colSpan={3}><Text variant="body-sm/normal" color="text-overlay-light">{tx("/i5uJ1", { count: count.toLocaleString(locale), date: formatDate(since, "h:mm A") })}</Text></td>
    <td colSpan={columns} />
    <td colSpan={2}><div className="memberRowActions"><button type="button" className="wc-focus-ring" onClick={(event) => { event.stopPropagation(); show(); }}>
      <Text tag="span" variant="body-sm/normal" color="text-overlay-light">{t("rkyOzK")}</Text><UserIcon size="custom" width={16} height={16} />
    </button></div></td>
  </tr>;
}

interface HeadingProps { guildId: string; filters: MemberFilters; text: string; anyone: boolean; update(patch: Partial<MemberFilters>): void; search(text: string): void }
function DirectoryHeading({ guildId, filters, text, anyone, update, search }: HeadingProps) {
  const prune = useAccess(() => canPruneMembers(guildId));
  return <header className="memberSearchHeader">
    <div className="memberSearchTitle"><Text tag="h2" variant="heading-sm/medium">{t(narrowed(filters) || filters.sort ? "BUqwK8" : "y12ALM")}</Text></div>
    <div className="memberSearchField"><SearchBar query={text} onChange={search} placeholder={t("NVoAM+")} /></div>
    <SortMembers guildId={guildId} filters={filters} update={update} />
    {anyone && <Button size="small" variant="secondary" onClick={() => openModal((close) => <SelectByList guildId={guildId} close={close} />)}>{t("w6lmZW")}</Button>}
    {prune && <Button size="small" variant="critical-secondary" aria-label={t("zbyz7p")} onClick={() => openModal((close) => <PruneMembers guildId={guildId} close={close} />)}>{t("2mIlKQ")}</Button>}
  </header>;
}

function useDirectory(guildId: string, showCodes: boolean) {
  const [filters, setFilters] = useState(empty);
  const [debounce, setDebounce] = useState(false);
  const [size, setSize] = useState<PageSize>(12);
  const [page, setPage] = useState(0);
  const [text, setText] = useState("");
  const [since, setSince] = useState(Date.now);
  const apply = useCallback((change: (prior: MemberFilters) => MemberFilters, wait = false) => {
    setDebounce(wait);
    setPage(0);
    setFilters(change);
  }, []);
  const refresh = useCallback(() => apply((prior) => ({ ...prior })), [apply]);
  const update = (patch: Partial<MemberFilters>) => apply((prior) => ({ ...prior, ...patch }), !!(patch.query || patch.invite));
  const picked = useJoinFilter(({ request }) => request?.guildId === guildId ? request : undefined);
  useEffect(() => {
    if (!picked) return;
    useJoinFilter.setState({ request: undefined });
    apply((prior) => ({ ...prior, source: picked.invite ? undefined : picked.source, invite: picked.invite }));
  }, [picked, apply]);
  const search = (value: string) => {
    setText(value);
    if (filters.query !== value.trim()) update({ query: value.trim() });
  };
  const reset = () => {
    setSince(Date.now());
    setText("");
    apply(empty);
  };
  const turn = (next: number) => { setDebounce(false); setPage(next); };
  const resize = (next: PageSize) => { setSize(next); turn(0); };
  return { filters, text, size, page, since, update, search, reset, refresh, turn, resize, results: useResults({ guildId, filters, size, page, showCodes, debounce, refresh }) };
}

function confirmNewMembers(show: () => void) {
  openModal((close) => <ConfirmModal title={t("5yTUuc")} subtitle={t("dRhrXh")} confirmText={t("TyCVIq")} cancelText={t("ETE/oC")} onClose={close} onConfirm={show} />);
}

function Directory({ guildId, manager, showCodes, leaveSettings }: DirectoryProps) {
  const { filters, text, size, page, since, update, search, reset, refresh, turn, resize, results: { valid, result, loading, last } } = useDirectory(guildId, showCodes);
  const { select, anyone } = useBulkAccess(guildId);
  const banning = useBulkBanPending(guildId);
  const arrivals = useArrivals(guildId, since);
  const table = useRef<HTMLDivElement>(null);
  useEffect(() => subscribeMemberUpdates(guildId), [guildId]);
  const jump = (next: number) => {
    if (page === next) return;
    table.current?.scrollIntoView({ block: "start" });
    turn(next);
  };
  const current = typeof result === "object" ? result : loading ? last : undefined, rows = current?.rows ?? [];
  const show = () => narrowed(filters) || filters.sort ? confirmNewMembers(reset) : reset();
  const notice = arrivals > 0 && <NewMembers count={arrivals} since={since} columns={1 + Number(manager) + Number(select)} show={show} />;
  return <><section ref={table} className={cx("memberResults", leaveSettings && "memberResults-compact")} aria-label={t("oclz3Z")}>
    <DirectoryHeading guildId={guildId} filters={filters} text={text} anyone={anyone} update={update} search={search} />
    <div className="memberLoader" data-loading={loading || undefined}><div /></div>
    <div className="memberResultsScroll scroller-base scroller-thin" data-updating={banning || undefined}>
      <table className="memberResultsTable" aria-busy={loading}>
        <MemberHeaders guildId={guildId} filters={filters} update={update} manager={manager} showCodes={showCodes}
          select={select && <SelectPage guildId={guildId} rows={rows} anyone={anyone} />} />
        <BulkBanStatus guildId={guildId} pending={banning} />
        {loading || rows.length ? <MemberResults guildId={guildId} manager={manager} showCodes={showCodes} rows={rows} sort={filters.sort} selectable={select} anyone={anyone}
          loading={loading} notice={notice} onFilter={(source, invite) => update(invite ? { invite, source: undefined } : { source, invite: undefined })} />
          : <SearchStatus valid={valid} result={result} retry={refresh} />}
      </table>
    </div>
    {current && <Pagination page={page} size={size} total={current.total} loading={loading} jump={jump} resize={resize} />}
    {select && <SelectionBar guildId={guildId} hidden={banning} />}
  </section>{leaveSettings && <ModViewHost guildId={guildId} leaveSettings={leaveSettings} />}</>;
}
