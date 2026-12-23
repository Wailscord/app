import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { AnchoredLayer, Scroller, Text, TextInput, useClickOutside, useEscapeLayer } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import { t } from "@/i18n";
import { CircleXIcon, MagnifyingGlassIcon } from "@/icons";
import { onRouteChange } from "@/router";
import { canAddTab, dismissTabPicker, useChannelTabs } from "@/router/channelTabs";
import { useUserStore } from "@/stores";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { ResultRow, resultId, useResultNavigation, useSwitcherSource } from "./QuickSwitcher";
import { newTabSuggestions, switcherResults, type SwitcherItem } from "./switcherResults";
import { isTabResult, openSwitcherTab } from "./switcherTabs";
import "./newTabPicker.css";

type Target = RefObject<HTMLButtonElement | null>;

function usePickerResults(query: string) {
  const { index, history, hidden, current, guildId, parent, messages } = useSwitcherSource(query, "picker");
  const frequent = useChannelTabs((s) => s.frequent);
  const recent = useChannelTabs((s) => s.recent);
  const tabs = useChannelTabs((s) => s.tabs);
  const sections = useMemo(() => {
    if (!query) return hidden ? [] : newTabSuggestions(index, frequent, recent, tabs, history, current, parent, isTabResult);
    const results = switcherResults(index, query, history, current, guildId, parent);
    return results.map(({ items }) => ({ label: "", items: items.filter((item) => item.id === "locked" || isTabResult(item)) }));
  }, [query, index, history, hidden, current, guildId, parent, messages, frequent, recent, tabs]);
  const items = useMemo(() => sections.flatMap((section) => section.items), [sections]);
  return { sections, items };
}

function SearchStatus({ query, count }: { query: string; count: number }) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    setMessage("");
    if (!query) return;
    const timer = window.setTimeout(() => setMessage(count ? t("S9BDBg", { count }) : t("AqkHKJ", { query })), 500);
    return () => window.clearTimeout(timer);
  }, [query, count]);
  return <span className="qs-status" role="status">{query && message}</span>;
}

function PickerDialog({ target }: { target: Target }) {
  const [query, setQuery] = useState("");
  const term = query.trim();
  const input = useRef<HTMLInputElement>(null);
  const clear = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(true);
  const { sections, items } = usePickerResults(term);
  const { scroller, listId, selected, optionId, setSelection, move } = useResultNavigation(items, query);
  const emptyId = `${listId}-empty`;

  function search(value: string) {
    setQuery(value);
    setSelection(undefined);
    input.current?.focus();
  }
  useEffect(() => {
    const button = target.current;
    const frame = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    return () => {
      cancelAnimationFrame(frame);
      if (returnFocus.current && document.activeElement === document.body && button?.isConnected) button.focus({ preventScroll: true });
    };
  }, [target]);
  useEscapeLayer((e) => {
    if (e.isComposing || e.repeat) return;
    if (query) search("");
    else dismissTabPicker();
  });

  function pick(item: SwitcherItem, trusted: boolean) {
    if (!useChannelTabs.getState().picker || (item.kind === "action" && !item.target)) return;
    const allowed = canAddTab();
    returnFocus.current = !allowed;
    dismissTabPicker();
    if (allowed) openSwitcherTab(item, trusted);
  }
  function dialogKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      (e.target === input.current && clear.current ? clear.current : input.current)?.focus();
    } else if (e.key.toLowerCase() === "t" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) dismissTabPicker();
    }
  }
  function inputKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (e.key !== "Enter") return move(e);
    e.preventDefault();
    if (selected && !e.repeat && !e.altKey) pick(selected, e.isTrusted);
  }

  return <div data-new-tab-picker data-popout-root className="new-tab-picker popoutAnimator popout-fade" role="dialog" tabIndex={-1}
    aria-modal aria-label={t("GR7NIF")} onKeyDown={dialogKey} onDoubleClick={(e) => e.stopPropagation()}>
    <TextInput inputRef={input} value={query} onChange={search} onKeyDown={inputKey} placeholder={t("++zIVN")} aria-label={t("++zIVN")}
      autoComplete="off" spellCheck={false} role="combobox" aria-autocomplete="list" aria-expanded={!!items.length}
      aria-controls={items.length ? listId : undefined} aria-activedescendant={optionId} aria-describedby={!items.length && !term ? emptyId : undefined}
      prefix={<MagnifyingGlassIcon size="sm" aria-hidden />} trailing={query ? <div className="textInputIcon">
        <button ref={clear} type="button" className="button icon-only input-accessory textInputIconButton" aria-label={t("VkKicb")} onClick={() => search("")}>
          <CircleXIcon size="xs" aria-hidden />
        </button>
      </div> : null} />
    {items.length ? <Scroller ref={scroller} id={listId} className="new-tab-list" role="listbox" tabIndex={-1} aria-label={t("KsjOJI")}
      onMouseDown={(e) => e.preventDefault()}>
      {sections.map(({ label, items: rows }) => <div key={label} role={label ? "group" : "presentation"} aria-label={label || undefined}>
        {label && <Text variant="body-sm/medium" color="text-muted" lineClamp={1} className="new-tab-heading" aria-hidden>{label}</Text>}
        {rows.map((item) => <ResultRow key={resultId(item)} item={item} id={`${listId}-${resultId(item)}`} selected={item === selected}
          onHover={() => setSelection(resultId(item))} onPick={(trusted) => pick(item, trusted)} />)}
      </div>)}
    </Scroller> : <Text id={emptyId} variant="body-sm/medium" color="text-muted" className="new-tab-empty">
      {term ? t("AqkHKJ", { query: term }) : t("6HQ6PJ")}
    </Text>}
    <SearchStatus query={term} count={items.length} />
  </div>;
}

export function NewTabPicker({ target }: { target: Target }) {
  const layer = useRef<HTMLDivElement>(null);
  const refs = useMemo(() => [layer, target], [target]);
  const modal = useModalOpen();
  const active = useChannelTabs((s) => s.treatment === 1 && s.picker);
  const account = useUserStore((s) => s.currentUserId);
  const preview = useRolePreviewStore((s) => s.byGuild.size > 0);
  const visible = active && !modal && !!account && !preview;
  useClickOutside(refs, dismissTabPicker, visible);
  useLayoutEffect(() => {
    if (visible) return onRouteChange(dismissTabPicker);
    if (active) dismissTabPicker();
  }, [active, visible]);
  if (!visible) return null;
  return <AnchoredLayer target={target} layerRef={layer} position="bottom" align="start" spacing={8} clampHeight>
    {() => <PickerDialog target={target} />}
  </AnchoredLayer>;
}
