import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Button, Clickable, ContextMenu, DiscoveryCoachmark, NewBadge, Popout, Scroller, Spinner, Text, Tooltip, type MenuEntry } from "@/components/common";
import type { Message } from "@/discord/types";
import { ArrowsUpDownIcon, CircleInformationIcon, FiltersHorizontalIcon, SettingsIcon, XLargeIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { dispatchHeaderShortcut } from "@/keybinds";
import { channelPath, navigate } from "@/router";
import { crossDMSearchEnabled, getChannel, getCurrentUserId, isListedConversation, isThread, useMessageStore, useUserSetting } from "@/stores";
import { searchAllDMs, searchHitChannel, searchMessages } from "@/stores/actions/channels";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { watchPageEdits } from "@/stores/pageEdits";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { settingError } from "@/views/settings/prefs";
import { changeDMSearchDefault, dockedPanel, useUIState } from "@/views/uiState";
import type { DMScope, SearchPanel } from "./DMSearchScope";
import { available, prefix, splitFilters } from "./filters";
import { searchHighlighter } from "./highlight";
import { localDMQuery, searchResolver, searchResultParent } from "./resolver";
import { lastSearchPage, PAGE_SIZE, PageLimitWarning, SearchPagination } from "./SearchPagination";
import { recordQuery } from "./SearchHistory";
import { SearchResultList } from "./SearchResultList";
import { searchQuestion } from "./smartQuery";
import { SmartResults } from "./SmartResults";
import { queryFromTokens, tokenize } from "./tokenizer";
import "./search.css";

type Sort = "newest" | "oldest" | "relevant";

type SearchProps = { search: SearchPanel; channelId: string };
type Page = { sort: Sort; page: number };
const positions = new WeakMap<SearchPanel, { request: Page; top: number }>();
type PageResult = { request: Page } & (
  | { status: "indexing" }
  | { status: "failed" }
  | { status: "ready"; hits: Message[]; total: number; historical: boolean; indexed?: number }
);

function searchAccount(search: SearchPanel, channelId: string) {
  const { scope, id } = search;
  const channel = getChannel(channelId);
  if (!channel || dockedPanel(useUIState.getState().sidePanels, channel) !== search) return null;
  if (scope === "dm" && channelId !== id) return null;
  if (scope === "allDMs" && !isListedConversation(channel)) return null;
  return channelBarrier(channel, scope === "guild" ? id : null) ? null : getCurrentUserId();
}

export function SearchResultsPanel({ search, channelId }: SearchProps) {
  const account = useAccess(() => searchAccount(search, channelId));
  const generation = useMessageStore((s) => s.generation);
  if (account == null) return null;
  return <SearchSession key={`${account}:${generation}:${search.scope}:${search.sessionId}`} account={account} search={search} channelId={channelId} />;
}

function SortButton({ sort, change }: { sort: Sort; change: (sort: Sort) => void }) {
  const [open, setOpen] = useState(false);
  function menu(close: () => void) {
    const items: MenuEntry[] = ([["newest", "CbaapP"], ["oldest", "OukXZj"], ["relevant", "q8gB52"]] as const)
      .map(([value, key]) => ({
        type: "radio", id: value, label: t(key), checked: sort === value,
        action: () => { if (sort !== value) change(value); close(); },
      }));
    return <ContextMenu inline onClose={close} aria-label={t("utp2hS")} items={[{ type: "group", items }]} />;
  }
  return <Popout position="bottom" align="right" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
    renderPopout={({ closePopout }) => menu(closePopout)}>
    <Button size="small" variant="secondary" icon={ArrowsUpDownIcon} aria-haspopup="menu" aria-expanded={open}>{t("XvNMNk")}</Button>
  </Popout>;
}

function BotResultsHint({ search, channelId, hits }: SearchProps & { hits: Message[] }) {
  const bots = hits.filter((hit) => hit.author.bot || hit.webhook_id != null).length;
  const shown = useDiscoveryContent(DiscoveryContent.SEARCH_AUTHOR_TYPE_SEARCH_RESULTS_HINT, hits.length >= 10 && bots / hits.length >= 0.75);
  if (!shown) return null;
  function filter() {
    const query = `${search.query.trimEnd()} ${prefix("AUTHOR_TYPE")} ${t("tPZo4p")}`;
    recordQuery(search.id, query);
    useUIState.getState().setSidePanel(channelId, { ...search, query, sessionId: crypto.randomUUID() });
  }
  return <div className="searchPageWarning searchHint"><CircleInformationIcon size="sm" /><Text variant="body-sm/medium">{tx("gQeg/R", {
    handleClick: "filter", $link: (children, key) => <button type="button" key={key} className="searchHintLink wc-focus-ring" onClick={filter}>{children}</button>,
  })}</Text></div>;
}

function DMSearchSettings({ search, channelId, sort, busy }: SearchProps & { sort: Sort; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLSpanElement>(null);
  const [saving, setSaving] = useState(false);
  const across = useUserSetting(crossDMSearchEnabled);
  const listed = useAccess(() => {
    const channel = getChannel(channelId);
    return channel && isListedConversation(channel);
  });
  const tip = DiscoveryContent.CROSS_DM_SEARCH_SETTING_EDUCATION_POPOVER;
  const hint = useDiscoveryContent(tip, !busy && !!listed);
  if (!listed) return null;
  const dismiss = () => { if (hint) void dismissDiscoveryContent(tip).catch(settingError); };
  function menu(close: () => void) {
    function choose(scope: DMScope) {
      close();
      if (across === (scope === "allDMs") || !searchAccount(search, channelId)) return;
      const query = scope === "dm" ? localDMQuery(search.query).value : search.query;
      const next = { ...search, scope, query, id: channelId, sessionId: search.scope === scope ? crypto.randomUUID() : search.sessionId };
      positions.set(next, { request: { sort, page: 0 }, top: 0 });
      setSaving(true);
      changeDMSearchDefault(search, next).catch(settingError).finally(() => setSaving(false));
    }
    return <ContextMenu inline onClose={close} aria-label={t("fb59v0")} items={[{ type: "group", label: t("/tMwrA"), items: [
      { type: "radio", id: "dm", label: t("jRkYAh"), checked: !across, action: () => choose("dm") },
      { type: "radio", id: "allDMs", label: t("lWpJ/t"), checked: across, action: () => choose("allDMs") },
    ] }]} />;
  }
  return <><Popout position="bottom" align="right" shouldShow={open} onRequestOpen={() => { dismiss(); setOpen(true); }} onRequestClose={() => setOpen(false)}
    renderPopout={({ closePopout }) => menu(closePopout)}>
    <span ref={button}><Button size="small" variant="secondary" icon={SettingsIcon} aria-label={t("3D5yo/")} disabled={saving} aria-haspopup="menu" aria-expanded={open} /></span>
  </Popout>
  <DiscoveryCoachmark shown={hint && !open} target={button} position="bottom" align="end" title={<>{t(across ? "8lklch" : "ji3jTF")} <NewBadge /></>}
    body={t(across ? "RMQZCa" : "v/PagC")} onClose={dismiss} /></>;
}

function ResultCount({ result, dms }: { result?: PageResult; dms?: number }) {
  const indexing = result?.status === "indexing" || (result?.status === "ready" && result.historical);
  const title = indexing ? t("G3EA+4") : result?.status === "ready" ? t("ZGVL3g", { count: result.total }) : t(result ? "BUqwK8" : "uixzLf");
  const progress = result?.status === "ready" && result.indexed != null ? t("4Y3O+O", { count: result.indexed }) : null;
  return <div className="searchCount" role="status">
    {indexing || !result ? <Tooltip text={progress}>
      <div className="searchProgress">
        <Spinner type="spinningCircle" aria-hidden /><Text variant="body-md/medium" color="text-strong">{title}</Text>
      </div>
    </Tooltip> : <Text variant="body-md/semibold" color="text-strong">{title}</Text>}
    {dms != null && <Text variant="body-xs/medium" color="text-subtle">
      {dms ? t("A2dqWG", { filterCount: dms }) : t("tc619d")}
    </Text>}
  </div>;
}

function parseSearch({ scope, id, query, sessionId }: SearchPanel) {
  const tokens = tokenize(query, searchResolver(scope === "guild" ? id : undefined));
  const filters = queryFromTokens(tokens);
  const { terms } = splitFilters(tokens, scope, false);
  return {
    filters, byAuthorType: terms.some((item) => item.field === "AUTHOR_TYPE"), count: terms.length, privateCount: terms.filter((item) => available(item.field, scope, true)).length,
    question: scope === "guild" ? searchQuestion(id, query, tokens, filters) : undefined,
    highlightText: searchHighlighter(typeof filters.content === "string" ? filters.content : undefined),
    channels: Array.isArray(filters.channel_id) ? filters.channel_id.length : 0,
    ids: scope === "allDMs" ? { session: sessionId, query: crypto.randomUUID() } : null,
  };
}

function SearchHits({ result, search, highlightText, retry, jump }: {
  result?: PageResult; search: SearchPanel; highlightText: ReturnType<typeof searchHighlighter>; retry: () => void;
  jump(hit: Message, destination?: string): void;
}) {
  if (!result) return null;
  if (result.status === "failed") return <div className="searchStatus">
    <Text color="text-feedback-critical" role="alert">{t("uvDZBZ")}</Text>
    <Button size="small" variant="secondary" onClick={retry}>{t("w3ND8L")}</Button>
  </div>;
  if (result.status === "indexing") return <div className="searchStatus">
    <Spinner /><Text>{t(search.scope === "guild" ? "AXPbZr" : search.scope === "dm" ? "Q0JJjv" : "Br0xJA")}</Text>
  </div>;
  return <SearchResultList hits={result.hits} search={search} offset={result.request.page * PAGE_SIZE} total={result.total}
    highlightText={highlightText} jump={jump} />;
}

function useSearchPage(account: string, search: SearchPanel, channelId: string) {
  const { scope, id } = search;
  const active = useEffectEvent(() => searchAccount(search, channelId) === account);
  const [parsed] = useState(() => parseSearch(search));
  const [request, setRequest] = useState<Page>(() => positions.get(search)?.request ?? { sort: "newest", page: 0 });
  const { sort, page } = request;
  const [response, setResponse] = useState<PageResult>();
  const result = response?.request === request ? response : undefined;
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopWatching: (() => void) | undefined;
    let attempts = 0;
    const filters = { ...parsed.filters, sort_by: sort === "relevant" ? "relevance" : "timestamp", sort_order: sort === "oldest" ? "asc" : "desc", offset: page * PAGE_SIZE };
    const run = async () => {
      if (!live || !active()) return;
      const edits = watchPageEdits((channel_id) => searchHitChannel({ channel_id }, search, parsed.filters.channel_id) != null);
      stopWatching = edits.stop;
      try {
        const res = parsed.ids == null
          ? await searchMessages(scope === "guild" ? "guild" : "dm", id, filters)
          : await searchAllDMs({ ...filters, limit: PAGE_SIZE }, parsed.ids.session, parsed.ids.query);
        if (!live || !active()) {
          edits.stop();
          return;
        }
        if (res.status === "indexing") {
          edits.stop();
          if (++attempts > 5) setResponse({ request, status: "failed" });
          else {
            setResponse({ request, status: "indexing" });
            timer = setTimeout(() => void run(), res.retryAfterMs);
          }
          return;
        }
        const { messages, total_results: total, doing_deep_historical_index, documents_indexed } = res.body;
        const hits: Message[] = [];
        for (const group of messages) {
          const hit = group.find((m) => m.hit === true) ?? group[0];
          if (hit.hit !== false) hits.push(hit);
        }
        const originalCount = hits.length;
        edits.follow(hits, (current) => {
          const remaining = Math.max(0, total - (originalCount - current.length));
          const last = lastSearchPage(remaining);
          if (page > last) {
            edits.stop();
            setRequest({ sort, page: last });
            return;
          }
          setResponse({ request, status: "ready", hits: current, total: remaining, historical: doing_deep_historical_index === true, indexed: documents_indexed });
        });
      } catch {
        edits.stop();
        if (live) setResponse({ request, status: "failed" });
      }
    };
    void run();
    return () => { live = false; clearTimeout(timer); stopWatching?.(); };
  }, [search, scope, id, parsed, request]);
  const total = response?.status === "ready" ? response.total : 0;
  return { parsed, request, setRequest, result, total };
}

function SearchSession({ account, search, channelId }: SearchProps & { account: string }) {
  const { scope } = search;
  const { parsed, request, setRequest, result, total } = useSearchPage(account, search, channelId);
  const { sort, page } = request;
  const scroller = useRef<HTMLDivElement>(null);
  const ready = result?.status === "ready";
  useLayoutEffect(() => {
    const saved = positions.get(search);
    if (saved?.request !== request) positions.set(search, { request, top: 0 });
    else if (ready && scroller.current) scroller.current.scrollTop = saved.top;
  }, [search, request, ready, channelId]);
  const filterCount = useStreamerMode(hidePersonalInformation) ? parsed.privateCount : parsed.count;
  const current = () => searchAccount(search, channelId) === account;
  function jump(hit: Message, destination?: string, conversationId?: string) {
    if (destination === channelId || !current()) return;
    const channel = searchHitChannel(hit, search, parsed.filters.channel_id);
    if (!channel || destination && destination !== channel.id && (!isThread(channel) || searchResultParent(channel)?.id !== destination)) return;
    const path = channelPath(channel.guild_id ?? null, destination ?? channel.id, destination ? undefined : hit.id);
    navigate(conversationId && !destination ? `${path}?conversation_id=${conversationId}` : path);
  }
  const hits = <SearchHits result={result} search={search} highlightText={parsed.highlightText} retry={() => setRequest({ sort, page })} jump={jump} />;
  return (
    <aside className="searchResultsPanel" aria-label={t("BUqwK8")}>
      <header className="searchResultsHeader">
        <ResultCount result={result} dms={scope === "allDMs" ? parsed.channels : undefined} />
        <div className="searchActions">
          <Button size="small" variant="secondary" icon={FiltersHorizontalIcon} onClick={() => dispatchHeaderShortcut("searchFilters")}>
            {filterCount ? t("uaR4sI", { filterCount }) : t("UdhTtk")}
          </Button>
          <SortButton sort={sort} change={(next) => setRequest({ sort: next, page: 0 })} />
          {scope !== "guild" && <DMSearchSettings search={search} channelId={channelId} sort={sort} busy={!result} />}
          <Clickable aria-label={t("DiGJy3")} className="searchClose" onClick={() => useUIState.getState().setSidePanel(channelId, undefined)}><XLargeIcon size="refresh_sm" /></Clickable>
        </div>
      </header>
      <Scroller ref={scroller} key={page} className="searchResultsScroller" type="auto" onScroll={({ currentTarget }) => {
        const saved = positions.get(search);
        if (ready && saved?.request === request) saved.top = currentTarget.scrollTop;
      }}>
        {result?.status === "ready" && <PageLimitWarning page={page} total={total} />}
        {page === 0 && result?.status === "ready" && !parsed.byAuthorType && <BotResultsHint search={search} channelId={channelId} hits={result.hits} />}
        {page === 0 && parsed.question ? <SmartResults question={parsed.question} channelId={channelId} current={current} jump={jump}
          keywords={result?.status === "ready" ? result.hits.length ? "hits" : "empty" : result?.status ?? "loading"}>{hits}</SmartResults> : hits}
      </Scroller>
      <SearchPagination total={total} page={page} busy={!result} change={(next) => {
        if (page !== next) setRequest({ sort, page: next });
      }} />
    </aside>
  );
}
