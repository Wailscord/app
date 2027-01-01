import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { AnchoredLayer, Avatar, Clickable, cx, Text, useEscapeLayer } from "@/components/common";
import { announce } from "@/components/common/announce";
import type { Channel, User } from "@/discord/types";
import { openAlert } from "@/views/menus/alert";
import { ArrowLargeLeftIcon, AtIcon, AttachmentIcon, FiltersHorizontalIcon, MagnifyingGlassIcon, TextIcon, UserIcon, XSmallIcon } from "@/icons";
import { t, tx, useLocale, type MessageKey } from "@/i18n";
import { useHeaderShortcut } from "@/keybinds";
import { usePhone } from "@/platform/phone";
import { crossDMSearchEnabled, getChannel, getCurrentUserId, getGuild, isListedConversation, useChannelStore, useGuildStore, useMemberStore, useRelationshipStore, useUserSetting, useUserStore } from "@/stores";
import { searchGuildMembers } from "@/stores/actions/composer";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { MAX_QUERY, useSearchHistoryStore } from "@/stores/searchHistory";
import { canSmartSearch, smartChannel, useSmartAccess } from "@/stores/smartSearch";
import { useSuggestedSearches } from "@/stores/suggestedSearches";
import { userAvatarURL, userTag } from "@/utils";
import { Calendar } from "@/views/events/DateTimeFields";
import { containsInvite, hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useChatSidePanel, useUIState } from "@/views/uiState";
import { DMSearchScope, type DMScope, type SearchPanel } from "./DMSearchScope";
import { answer, available, choices, FIRST_SEARCH_DAY, inChannels, prefix, today, type Choice, type Scope } from "./filters";
import { conversationName, currentChannelFilter, localDMQuery, searchResolver } from "./resolver";
import { ChoiceIcon, SearchFiltersModal } from "./SearchFiltersModal";
import { HistoryHeading, HistoryLabel, historyOptions, recordQuery, SearchHeading } from "./SearchHistory";
import { activeFilter, tokenize, type FilterName, type Token } from "./tokenizer";
import "./search.css";
import "./smartSearch.css";

interface Suggestion extends Choice {
  filter?: boolean; more?: boolean; findHere?: boolean; icon?: typeof UserIcon; tokens?: Token[]; suggested?: boolean;
  heading?: MessageKey;
  search?: Token[];
  field?: FilterName;
  hint?: [filter: string, text: string];
  calendar?: boolean;
}
const TITLES: Partial<Record<FilterName, MessageKey>> = {
  FROM: "catERA", MENTIONS: "l3K4B/", IN: "vHyCgl", HAS: "IC7gHM", PINNED: "3O97d7", AUTHOR_TYPE: "PRnhjj",
};
const QUICK_FILTERS = [
  ["FROM", UserIcon, "ktr6z5", "E466pL"], ["IN", TextIcon, "VMjDvS", "GpM+/7"],
  ["HAS", AttachmentIcon, "IhIpc7", "bhSYbc"], ["MENTIONS", AtIcon, "fpKv9Y", "BYvFWl"],
] as const;

function filterRows(scope: Scope, hidden: boolean): Suggestion[] {
  const rows: Suggestion[] = [];
  for (const [name, icon, key, hint] of QUICK_FILTERS) {
    if (available(name, scope, hidden)) rows.push({ icon, label: t(key), hint: [prefix(name), t(hint)], value: prefix(name), filter: true });
  }
  rows.push({ icon: FiltersHorizontalIcon, label: t("diOL4i"), hint: ["", t("1axf1T")], value: "", more: true });
  rows[0].heading = "UdhTtk";
  return rows;
}

function answerRows(channel: Channel, text: string, scope: Scope, hidden: boolean, ids: string[]) {
  const rows: Suggestion[] = [];
  for (const [field, icon] of [["FROM", UserIcon], ["IN", TextIcon], ["MENTIONS", AtIcon]] as const) {
    if (!available(field, scope, hidden)) continue;
    for (const [i, choice] of choices(field, channel, scope, text, ids).slice(0, 3).entries()) {
      rows.push({ ...choice, field, icon, heading: i ? undefined : TITLES[field], hint: choice.user && [prefix(field), choice.user.username] });
    }
  }
  return rows;
}

export function suggestions(channel: Channel, query: string, caret: number, scope: Scope, hidden: boolean, questions: readonly string[], hideInvites: boolean) {
  const tokens = tokenize(query, searchResolver(channel.guild_id));
  const active = activeFilter(tokens, caret);
  const field = active.filter?.type.slice(7) as FilterName | undefined;
  const typed = field ? undefined : tokens.find((token) => token.type === "NON_TOKEN" && token.start <= caret && token.end >= caret);
  const start = active.answer?.start ?? active.filter?.end ?? typed?.start ?? caret;
  const end = active.answer?.end ?? typed?.end ?? caret;
  const items: Suggestion[] = [];
  if (field) {
    if (field === "BEFORE" || field === "ON" || field === "AFTER") items.push({ label: "", value: "", calendar: true });
    else if (available(field, scope, hidden)) {
      for (const choice of choices(field, channel, scope, active.text, inChannels(tokens))) items.push(choice);
      if (items.length) items[0] = { ...items[0], heading: TITLES[field] };
    }
  } else if (!query.trim()) {
    if (scope === "allDMs" && !hidden) {
      items.push({ icon: MagnifyingGlassIcon, label: t("VGEH/0", { channelName: conversationName(channel) }), value: currentChannelFilter(channel, true).trim(), findHere: true });
    }
    items.push(...filterRows(scope, hidden));
    if (!hidden) {
      for (const text of questions) {
        if (!hideInvites || !containsInvite(text)) items.push({ icon: MagnifyingGlassIcon, label: text, value: text, suggested: true });
      }
      for (const item of historyOptions(channel.guild_id ?? channel.id, scope)) items.push({ ...item, icon: MagnifyingGlassIcon });
    }
  } else {
    items.push({ icon: MagnifyingGlassIcon, label: query, value: query, search: tokens });
    const text = typed?.full().trim();
    const answers = text ? answerRows(channel, text, scope, hidden, inChannels(tokens)) : [];
    if (answers.length) items.push({ icon: FiltersHorizontalIcon, label: t("M1tf+7"), value: "", more: true }, ...answers);
    else items.push(...filterRows(scope, hidden));
  }
  const answering = !!field && !!TITLES[field];
  const people = scope === "guild" && !hidden && (!field || field === "FROM" || field === "MENTIONS") ? (field ? active.text : typed?.full().trim() ?? "") : "";
  return { start, end, items, answering, people };
}

export function ChannelSearch({ channel }: { channel: Channel }) {
  const account = useAccess(() => channelBarrier(channel, channel.guild_id ?? null) ? null : getCurrentUserId());
  const allByDefault = useUserSetting(() => isListedConversation(channel) && crossDMSearchEnabled());
  return account && <SearchBox key={`${account}:${channel.id}:${allByDefault}`} channel={channel} account={account} allByDefault={allByDefault} />;
}

function useSearchDraft(channel: Channel, account: string, allByDefault: boolean) {
  const panel = useChatSidePanel(channel);
  const search = panel?.kind === "search" ? panel : undefined;
  const [draftScope, setDraftScope] = useState<DMScope>();
  const scope = channel.guild_id != null ? "guild" : draftScope ?? search?.scope ?? (allByDefault ? "allDMs" : "dm");
  const [draft, setDraft] = useState<{ value: string; search?: SearchPanel }>();
  if (draft && draft.search !== search) setDraft(undefined);
  const setQuery = (value: string | undefined) => setDraft(value == null ? undefined : { value, search });
  const query = draft?.value ?? search?.query ?? "";
  const [dialog, setDialog] = useState<{ query: string; scope: Scope }>();
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [selection, select] = useState<Suggestion>();
  const inputRef = useRef<HTMLInputElement>(null);
  useHeaderShortcut((action) => {
    const input = inputRef.current;
    if (!input) return;
    if (action === "searchFilters") {
      if (search) setDialog({ scope: search.scope, query: search.query });
      input.blur();
      return;
    }
    if (action !== "searchChannel" && action !== "search") {
      if (focused && action !== "readTop") {
        input.blur();
        setFocused(false);
      }
      return;
    }
    const local = action === "searchChannel";
    const acrossDMs = isListedConversation(channel) && (!local || (allByDefault && !hidePersonalInformation(useStreamerMode.getState())));
    const prefix = local ? currentChannelFilter(channel, acrossDMs) : "";
    if (channel.guild_id == null) setDraftScope(acrossDMs ? "allDMs" : "dm");
    const next = query.startsWith(prefix) ? query : prefix;
    setQuery(next);
    select(undefined);
    setCaret(next.length);
    input.focus();
    requestAnimationFrame(() => input.setSelectionRange(prefix.length, next.length));
  });
  const submit = (value: string, target: Scope) => {
    if (account !== getCurrentUserId() || channelBarrier(channel, channel.guild_id ?? null)) return;
    const current = getChannel(channel.id);
    if (target === "allDMs" && (!current || !isListedConversation(current))) return;
    if (target === "dm" && value.includes(":")) value = localDMQuery(value).value;
    const id = channel.guild_id ?? channel.id;
    recordQuery(id, value);
    if (value.trim()) announce(t("pKCxWP"));
    useUIState.getState().setSidePanel(channel.id, value.trim()
      ? { kind: "search", scope: target, id, query: value, sessionId: crypto.randomUUID() } : undefined);
    setDialog(undefined); setQuery(undefined); setDraftScope(undefined); select(undefined);
    setFocused(false); inputRef.current?.blur();
  };
  return { scope, setDraftScope, query, setQuery, caret, setCaret, focused, setFocused, selection, select, inputRef, dialog, setDialog, submit };
}

function useSuggestions(channel: Channel, query: string, caret: number, scope: Scope, hidden: boolean, focused: boolean) {
  const locale = useLocale();
  const channels = useChannelStore((s) => focused && s.v);
  const guilds = useGuildStore((s) => focused && s.v);
  const members = useMemberStore((s) => focused && s.v);
  const users = useUserStore((s) => focused && s.v);
  const relationships = useRelationshipStore((s) => focused && s.v);
  const recent = useSearchHistoryStore((s) => focused && !query.trim() && !hidden && s.v);
  const hideInvites = useStreamerMode(hideInstantInvites);
  const guildId = focused && !hidden && !query.trim() && scope === "guild" ? channel.guild_id : undefined;
  const source = useMemo(() => guildId ? { guildId, channelIds: [] } : undefined, [guildId]);
  const allowed = useSmartAccess(source, channel.id);
  const questions = useSuggestedSearches(allowed ? source : undefined, 3);
  const options = useMemo(() => focused ? suggestions(channel, query, caret, scope, hidden, questions.items, hideInvites) : { start: 0, end: 0, items: [], answering: false, people: "" },
    [focused, channel, query, caret, scope, hidden, locale, channels, guilds, members, users, relationships, recent, hideInvites, questions.items]);
  const guild = channel.guild_id;
  useEffect(() => { if (guild && options.people) searchGuildMembers(guild, options.people); }, [guild, options.people]);
  function ask(item: Suggestion, submit: (value: string, scope: Scope) => void) {
    const mode = useStreamerMode.getState();
    if (!source || !canSmartSearch(source) || !smartChannel(source.guildId, channel.id) ||
      hidePersonalInformation(mode) || hideInstantInvites(mode) && containsInvite(item.value)) return;
    submit(item.value, scope);
    questions.advance();
  }
  return { ...options, ask, loading: questions.loading && !questions.items.length };
}

function SearchPeople({ user, name, children }: { user?: User; name: string; children?: ReactNode }) {
  return <span className="searchLabelParts">
    {user && <Avatar src={userAvatarURL(user, false, 16)} size={16} />}
    <Text tag="span" variant="body-sm/semibold">{name}</Text>{children}
  </span>;
}

function SuggestionLabel({ item, guildId }: { item: Suggestion; guildId?: string }) {
  if (item.search) return <Text tag="span" variant="body-sm/medium" color="text-strong" className="searchLabelParts">
    {tx("rCnaoo", { value: <HistoryLabel key="value" tokens={item.search} guildId={guildId} /> })}
  </Text>;
  if (item.tokens) return <HistoryLabel tokens={item.tokens} guildId={guildId} />;
  if (item.user) return item.field ? <SearchPeople user={item.user} name={item.label} />
    : <SearchPeople name={item.label}><Text tag="span" variant="body-sm/medium" color="text-subtle">{userTag(item.user)}</Text></SearchPeople>;
  if (item.channel && item.field) return <span className="searchLabelParts">
    <Text tag="span" variant="body-sm/medium" color="text-strong">{prefix(item.field)}</Text>
    <span className="searchChannelName"><ChoiceIcon choice={item} size={14} /><Text tag="span" variant="body-sm/semibold" color="text-strong">{item.label}</Text></span>
  </span>;
  return <Text variant={item.channel ? "body-sm/semibold" : "body-sm/medium"} color={item.suggested ? "currentColor" : "text-strong"}>{item.label}</Text>;
}

function SuggestionHint({ hint: [filter, text] }: { hint: [string, string] }) {
  return <span className="searchLabelParts">
    {filter && <Text tag="span" variant="body-sm/semibold" color="text-subtle">{filter}</Text>}
    <Text tag="span" variant="body-sm/medium" color="text-muted">{text}</Text>
  </span>;
}

const questionSlots = [0, 1, 2];

function Suggestions({ channel, items, selected, loading, choose, reset }: {
  channel: Channel; items: Suggestion[]; selected: number; loading: boolean; choose: (option: Suggestion) => void; reset: () => void;
}) {
  return <div id="search-autocomplete" role="listbox" aria-busy={loading} aria-label={t("8Zkyw+")} className="scroller-base scroller-thin">
    {items.map((s, i) => {
      const heading = s.heading ?? (s.suggested && !items[i - 1]?.suggested ? "HbJ7eD" : undefined);
      const history = s.tokens && !items[i - 1]?.tokens;
      return <Fragment key={`${i}:${s.value}`}>
        {i > 0 && (heading || history) && <div className="searchDivider" />}
        {heading && <SearchHeading title={heading} />}
        {history && <HistoryHeading id={channel.guild_id ?? channel.id} reset={reset} />}
        <Clickable id={`search-option-${i}`} role="option" tabIndex={-1} aria-selected={selected === i}
          aria-label={s.search ? t("rCnaoo", { value: s.value }) : s.tokens || s.suggested ? t("WoiGrV", { suggestion: s.value }) : undefined}
          className={cx("searchOption", s.suggested && "suggested")} onClick={() => choose(s)}>
          <span className="searchOptionIcon">{s.icon ? <s.icon size="sm" /> : <ChoiceIcon choice={s} />}</span>
          <div><SuggestionLabel item={s} guildId={channel.guild_id} />{s.hint && <SuggestionHint hint={s.hint} />}</div>
        </Clickable>
        {s.more && loading && <div aria-hidden>
          <div className="searchDivider" />
          <SearchHeading title="HbJ7eD" />
          {questionSlots.map((n) => <span className="smartQuestionLoading" key={n} />)}
        </div>}
      </Fragment>;
    })}
  </div>;
}

function useSelected({ items, answering }: { items: Suggestion[]; answering: boolean }, selection: Suggestion | undefined, typing: boolean) {
  useEffect(() => {
    if (typing) announce(t("ZGVL3g", { count: items.length }), "polite");
  }, [typing, items.length]);
  if (!selection) return answering && items.length ? 0 : -1;
  return items.findIndex((s) => s.suggested === selection.suggested && s.field === selection.field && s.value === selection.value);
}

function nextOption(selected: number, count: number, down: boolean) {
  const index = down ? (selected + 1) % count : (Math.max(0, selected) + count - 1) % count;
  document.getElementById(`search-option-${index}`)?.scrollIntoView({ block: "nearest" });
  return index;
}

function SearchPopup({ input, calendar, children }: { input: RefObject<HTMLInputElement | null>; calendar?: boolean; children: ReactNode }) {
  return <div className={cx("searchAutocomplete", calendar && "searchDates")} onMouseDown={(e) => e.preventDefault()} onKeyDown={(e) => {
    if (e.key === "Escape" || !calendar && (e.key === "Enter" || e.key === "ArrowDown")) { e.preventDefault(); input.current?.focus(); }
  }}>{children}</div>;
}

function searchPlaceholder(channel: Channel, scope: Scope, hidden: boolean) {
  if (scope === "guild") return t("LDZtFO", { name: getGuild(channel.guild_id)?.name ?? "" });
  if (scope === "allDMs") return t("m7OrlR");
  return hidden ? t("jRkYAh") : t("LDZtFO", { name: conversationName(channel) });
}

function completeQuery(query: string, start: number, end: number, value: string) {
  const tail = query.slice(end);
  const insert = value + (tail.startsWith(" ") ? "" : " ");
  return { next: `${query.slice(0, start)}${insert}${tail}`, caret: start + value.length + 1 };
}

function ClearButton({ empty, onClear }: { empty: boolean; onClear(): void }) {
  return <Clickable className="searchIcon" data-empty={empty} aria-label={empty ? t("pw+r5b") : t("DiGJy3")} onMouseDown={(e) => e.preventDefault()} onClick={onClear}>
    <MagnifyingGlassIcon size="xs" /><XSmallIcon size="xs" />
  </Clickable>;
}

function SearchTokens({ input, query, guildId }: { input: RefObject<HTMLInputElement | null>; query: string; guildId?: string }) {
  const mirror = useRef<HTMLDivElement>(null);
  const tokens = useMemo(() => tokenize(query, searchResolver(guildId)), [query, guildId]);
  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    const follow = () => { if (mirror.current) mirror.current.scrollLeft = field.scrollLeft; };
    follow();
    field.addEventListener("scroll", follow);
    return () => field.removeEventListener("scroll", follow);
  }, [input, query]);
  return <div ref={mirror} className="searchTokens" aria-hidden="true">
    {tokens.map((token) => <span key={token.start} className={token.type.startsWith("FILTER_") ? "searchFilter" : token.type.startsWith("ANSWER_") ? "searchAnswer" : undefined}>{token.full()}</span>)}
  </div>;
}

function SearchBox({ channel, account, allByDefault }: { channel: Channel; account: string; allByDefault: boolean }) {
  const { scope, setDraftScope, query, setQuery, caret, setCaret, focused, setFocused, selection, select, inputRef, dialog, setDialog, submit } = useSearchDraft(channel, account, allByDefault);
  const hidden = useStreamerMode(hidePersonalInformation);
  const rootRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const options = useSuggestions(channel, query, caret, scope, hidden, focused);
  const selected = useSelected(options, selection, focused && query !== "");
  const setSelected = (index: number) => select(options.items[index]);
  const canChooseScope = isListedConversation(channel);
  const expanded = focused && (canChooseScope || options.items.length > 0);
  const phone = usePhone();
  const leave = () => { setQuery(undefined); setFocused(false); inputRef.current?.blur(); };
  useEscapeLayer(leave, phone && focused);
  const choose = (s: Suggestion) => {
    if (s.suggested) return options.ask(s, submit);
    if (s.tokens || s.findHere || s.search) return submit(s.value, scope);
    if (s.more) {
      setDialog({ scope, query }); setFocused(false); return inputRef.current?.blur();
    }
    const value = s.filter ? s.value : s.field ? `${prefix(s.field)} ${answer(s)}` : answer(s);
    const { next, caret: pos } = completeQuery(query, options.start, options.end, value);
    if (next.length > MAX_QUERY) return openAlert({ title: t("nOqJcX"), body: t("zzAcsv"), confirmText: t("qcYY+/") });
    if (!s.filter && !s.field) return submit(next, scope);
    setQuery(next); setCaret(pos); setSelected(-1); inputRef.current?.focus();
    requestAnimationFrame(() => inputRef.current?.setSelectionRange(pos, pos));
  };
  const clear = () => { setQuery(""); setCaret(0); setSelected(-1); };
  const pickDate = (date: string) => submit(completeQuery(query, options.start, options.end, date).next, scope);
  const reset = () => {
    const typing = focused || !query;
    if (query) submit("", scope);
    if (typing) inputRef.current?.focus();
  };
  const keyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      if (query) clear();
      else submit("", scope);
    } else if (e.key === "ArrowUp" && canChooseScope && selected <= 0) {
      layerRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && options.items.length && !options.items[0].calendar) {
      setSelected(nextOption(selected, options.items.length, e.key === "ArrowDown"));
    } else if (e.key === "Enter") {
      if (options.items[selected] && !options.items[selected].calendar) choose(options.items[selected]);
      else if (query.trim()) submit(query, scope);
    } else return;
    e.preventDefault(); e.stopPropagation();
  };
  return (
    <div ref={rootRef} className={`channelSearch ${focused || query !== "" ? "open" : ""}`}
      onBlur={(e) => {
        if (e.relatedTarget !== inputRef.current && !layerRef.current?.contains(e.relatedTarget)) setFocused(false);
      }}>
      {phone && (focused || query !== "") && <Clickable className="searchBack" aria-label={t("B9vzIP")} onMouseDown={(e) => e.preventDefault()}
        onClick={() => submit("", scope)}><ArrowLargeLeftIcon size="sm" /></Clickable>}
      <div className="searchBar">
        <SearchTokens input={inputRef} query={query} guildId={channel.guild_id} />
        <input ref={inputRef} role="combobox" aria-expanded={expanded} aria-controls={expanded ? "search-autocomplete" : undefined} aria-label={t("pw+r5b")}
          aria-activedescendant={options.items[selected] && `search-option-${selected}`} placeholder={searchPlaceholder(channel, scope, hidden)} value={query} maxLength={MAX_QUERY}
          onChange={(e) => { setQuery(e.currentTarget.value); setCaret(e.currentTarget.selectionStart ?? 0); setSelected(-1); }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)} onFocus={() => { setFocused(true); setSelected(-1); }} onKeyDown={keyDown} />
        <ClearButton empty={query === ""} onClear={reset} />
      </div>
      {dialog && <SearchFiltersModal key={String(hidden)} channel={channel} scope={dialog.scope} query={dialog.query} hidden={hidden}
        onClose={() => setDialog(undefined)} apply={(value) => submit(value, dialog.scope)} />}
      {expanded && <AnchoredLayer target={rootRef} layerRef={layerRef} position="bottom" align="end" spacing={8} clampHeight>{() =>
        <SearchPopup input={inputRef} calendar={options.items[0]?.calendar}>
          {canChooseScope && scope !== "guild" && <DMSearchScope scope={scope} onChange={(target) => {
            if (target === "dm" && query.includes(":")) {
              const { value } = localDMQuery(query);
              setQuery(value); setCaret(value.length);
            }
            setDraftScope(target); setSelected(-1);
          }} />}
          {options.items[0]?.calendar ? <Calendar value={today()} min={FIRST_SEARCH_DAY} max={today()} autoFocus={false} onSelect={pickDate} /> : <Suggestions channel={channel} items={options.items} selected={selected} loading={options.loading} choose={choose} reset={() => setSelected(-1)} />}
        </SearchPopup>}
      </AnchoredLayer>}
    </div>
  );
}
