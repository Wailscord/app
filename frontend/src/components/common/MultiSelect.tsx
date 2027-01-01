import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { matchSorter } from "match-sorter";
import { ChevronLargeDownIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { AnchoredLayer, useClickOutside, useEscapeLayer } from "./layer/Layer";
import { ListBox, type SelectOption } from "./ListBox";
import { InputWrapper } from "./TextInput";
import { Text } from "./Text";
import { cx } from "./cx";
import "./select.css";

export interface MultiSelectOption<V extends string> extends SelectOption<V> { label: string }

interface MultiSelectProps<V extends string> {
  options: readonly MultiSelectOption<V>[];
  value: readonly V[];
  onChange(value: V[]): void;
  placeholder?: string;
  disabled?: boolean;
  maxVisibleItems?: number;
  "aria-label": string;
}

interface TagsProps<V extends string> {
  tags: readonly MultiSelectOption<V>[];
  list: RefObject<HTMLUListElement | null>;
  disabled: boolean;
  remove(value: V): void;
  leave(): void;
}

function Tags<V extends string>({ tags, list, disabled, remove, leave }: TagsProps<V>) {
  function keyDown(event: KeyboardEvent<HTMLLIElement>, value: V) {
    const { previousElementSibling: previous, nextElementSibling: next } = event.currentTarget;
    const focus = (element: Element | null) => { if (element instanceof HTMLElement) element.focus(); else leave(); };
    if (event.key === "Backspace" || event.key === "Delete") {
      focus(previous ?? next);
      remove(value);
    } else if (event.key === "ArrowLeft") focus(previous ?? event.currentTarget);
    else if (event.key === "ArrowRight") focus(next);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }
  return <ul ref={list} className="selectTags">
    {tags.map(({ value, label, disabled: fixed }) => <li key={value} className="selectTag" tabIndex={-1} onKeyDown={(event) => keyDown(event, value)}>
      <Text tag="span" variant="body-sm/normal" color="currentColor" className="selectTagLabel">{label}</Text>
      <button type="button" tabIndex={-1} disabled={disabled || fixed} aria-label={`${t("N86XcP")} ${label}`}
        onMouseDown={(event) => event.preventDefault()} onClick={(event) => { event.stopPropagation(); remove(value); }}><XSmallIcon size="xs" /></button>
    </li>)}
  </ul>;
}

function step(key: string, active: number, count: number) {
  switch (key) {
    case "ArrowDown": return Math.min(active + 1, count - 1);
    case "PageDown": return Math.min(active + 10, count - 1);
    case "ArrowUp": return Math.max(active - 1, 0);
    case "PageUp": return Math.max(active - 10, 0);
    case "Home": return 0;
    case "End": return count - 1;
  }
}

export function MultiSelect<V extends string>({ options, value, onChange, placeholder = t("A+pfVR"), disabled = false, maxVisibleItems, ...aria }: MultiSelectProps<V>) {
  const id = useId();
  const field = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false), [query, setQuery] = useState(""), [active, setActive] = useState(-1);
  const tags = useMemo(() => value.flatMap((item) => options.find((option) => option.value === item) ?? []), [options, value]);
  const items = useMemo(() => query ? matchSorter(options, query, { keys: ["label"] }) : options, [options, query]);
  const close = () => {
    setOpen(false);
    setQuery("");
    setActive(-1);
  };
  const show = () => {
    if (disabled) return;
    setOpen(true);
    input.current?.focus();
  };
  const refs = useMemo(() => [field, layer], []);
  useClickOutside(refs, close, open);
  useEscapeLayer(close, open);
  useLayoutEffect(() => {
    if (open && active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, id, active]);
  useLayoutEffect(() => { input.current?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [tags.length]);
  const toggle = (item: V) => onChange(value.includes(item) ? value.filter((other) => other !== item) : [...value, item]);
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const next = step(event.key, active, items.length);
    if (next != null && (open || event.key.startsWith("Arrow") || event.key.startsWith("Page"))) {
      if (open) setActive(next);
      else show();
    } else if (event.key === "Enter") {
      const item = items.at(active);
      if (!open) show();
      else if (active >= 0 && item && !item.disabled) toggle(item.value);
    } else if (event.key === "Backspace" && !query && list.current?.lastElementChild instanceof HTMLElement) list.current.lastElementChild.focus();
    else return;
    event.preventDefault();
  }
  return <div ref={field} className="selectFieldContainer fullWidth" data-mana-component="combobox" onBlur={({ currentTarget, relatedTarget }) => {
    if (relatedTarget && !currentTarget.contains(relatedTarget) && !layer.current?.contains(relatedTarget)) close();
  }}>
    <InputWrapper disabled={disabled} className={cx("selectField", open && "isFocused")}>
      <div className={cx("selectTagScroller", tags.length > 0 && "hasTags")} onClick={show}>
        {tags.length > 0 && <Tags tags={tags} list={list} disabled={disabled} remove={toggle} leave={() => input.current?.focus()} />}
        <input ref={input} type="text" role="combobox" autoComplete="off" spellCheck={false} disabled={disabled} aria-label={aria["aria-label"]}
          aria-haspopup="listbox" aria-autocomplete="list" aria-expanded={open} aria-controls={open && items.length ? id : undefined}
          aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined} placeholder={tags.length ? undefined : placeholder} value={query}
          onChange={({ currentTarget }) => { setQuery(currentTarget.value); setActive(-1); setOpen(true); }} onKeyDown={keyDown} />
      </div>
      <button type="button" className="selectChevron" tabIndex={-1} aria-hidden disabled={disabled} onMouseDown={(event) => event.preventDefault()}
        onClick={() => open ? close() : show()}><ChevronLargeDownIcon className={cx("selectChevronIcon", open && "isOpen")} size="refresh_sm" /></button>
    </InputWrapper>
    {open && <AnchoredLayer target={field} layerRef={layer} position="bottom" align="start" spacing={4} clampHeight>
      {() => <ListBox id={id} options={items} selected={value} multiple active={active} width={field.current?.offsetWidth ?? 0} maxVisibleItems={maxVisibleItems}
        empty={query.trim() ? t("bPKiId", { query: query.trim() }) : t("db85vU")} onPick={toggle} onHover={setActive} />}
    </AnchoredLayer>}
  </div>;
}
