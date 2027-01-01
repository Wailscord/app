import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronLargeDownIcon, CircleXIcon } from "@/icons";
import { t } from "@/i18n";
import { AnchoredLayer, useClickOutside, useEscapeLayer } from "./layer/Layer";
import { ListBox, type SelectOption } from "./ListBox";
import { InputWrapper } from "./TextInput";
import { Text } from "./Text";
import { cx } from "./cx";
import "./select.css";

export type { SelectOption } from "./ListBox";

export interface SelectProps<V extends string> {
  options: SelectOption<V>[];
  value: V | null | undefined;
  onChange: (value: V) => void;
  placeholder?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  position?: "top" | "bottom";
  maxVisibleItems?: number;
  onClear?: () => void;
  variant?: "text";
  "aria-label"?: string;
  className?: string;
}

interface SearchableSelectProps {
  label: string;
  maxVisibleItems?: number;
  value: string;
  text: string;
  placeholder?: string;
  onQueryChange?: (query: string) => void;
  options: (query: string) => SelectOption<string>[];
  onChange: (value: string) => void;
  onClear?: () => void;
  disabled?: boolean;
}

export function SearchableSelect({ label, value, text, placeholder, onQueryChange, options, onChange, onClear, disabled, maxVisibleItems }: SearchableSelectProps) {
  const id = useId(), field = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState<string | null>(null), [active, setActive] = useState(0);
  const open = query !== null && !disabled;
  const items = useMemo(() => open ? options(query) : [], [open, query, options]);
  const close = () => {
    setQuery(null);
    if (query) onQueryChange?.("");
  };
  useEscapeLayer(close, open);
  const show = () => {
    if (open || disabled) return;
    setActive(0);
    setQuery("");
  };
  const pick = (choice: string) => {
    close();
    onChange(choice);
  };
  useLayoutEffect(() => {
    if (open) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, id, query, active]);
  const keyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) show();
      else if (items.length) setActive((active + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (!open) show();
      else if (items[active] && !items[active].disabled) pick(items[active].value);
    }
  };
  return <div ref={field} className="selectFieldContainer fullWidth searchableSelect">
    <InputWrapper disabled={disabled} className={cx("selectField", open && "isFocused")}>
      <input type="text" autoComplete="off" spellCheck={false} aria-label={label} role="combobox" aria-autocomplete="list"
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open && items.length ? id : undefined}
        aria-activedescendant={open && items[active] ? `${id}-${active}` : undefined}
        value={query ?? text} placeholder={placeholder ?? text} disabled={disabled} onFocus={show} onClick={show} onBlur={close}
        onKeyDown={keyDown} onChange={(event) => {
          setActive(0);
          setQuery(event.currentTarget.value);
          onQueryChange?.(event.currentTarget.value);
        }} />
      {onClear && value && <button type="button" className="selectClear" disabled={disabled} aria-label={t("VkKicb")}
        onClick={() => { close(); onClear(); field.current?.querySelector("input")?.focus(); }}>
        <CircleXIcon size="xs" />
      </button>}
      <span className="selectChevron" aria-hidden><ChevronLargeDownIcon className={cx("selectChevronIcon", open && "isOpen")} size="refresh_sm" /></span>
    </InputWrapper>
    {open && <AnchoredLayer target={field} layerRef={layer} position="bottom" align="start" spacing={4} clampHeight>
      {() => <ListBox id={id} options={items} selected={value ? [value] : []} active={active} width={field.current?.offsetWidth ?? 0} maxVisibleItems={maxVisibleItems}
        empty={query?.trim() ? t("bPKiId", { query: query.trim() }) : t("db85vU")} onPick={pick} onHover={setActive} />}
    </AnchoredLayer>}
  </div>;
}

const TYPE_AHEAD = 750;

function useSelectList<V extends string>(id: string, options: readonly SelectOption<V>[], value: V | null | undefined, onChange: (value: V) => void) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const followKeyboard = useRef(false);
  const typed = useRef({ text: "", at: 0 });
  useLayoutEffect(() => {
    if (!open || !followKeyboard.current) return;
    followKeyboard.current = false;
    document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, id]);
  const move = (index: number) => {
    followKeyboard.current = true;
    setActive(index);
    setOpen(true);
  };
  const show = () => move(Math.max(0, options.findIndex((option) => option.value === value)));
  const close = () => setOpen(false);
  const pick = (next: V) => {
    onChange(next);
    close();
  };
  const typeAhead = (event: KeyboardEvent) => {
    if (event.key.length > 1 || event.metaKey || event.ctrlKey || event.altKey) return;
    const text = (event.timeStamp - typed.current.at < TYPE_AHEAD ? typed.current.text : "") + event.key.toLowerCase();
    typed.current = { text, at: event.timeStamp };
    const match = options.findIndex(({ label }) => typeof label === "string" && label.toLowerCase().startsWith(text));
    if (match >= 0) move(match);
  };
  const keyDown = (event: KeyboardEvent) => {
    const last = options.length - 1;
    const option = open ? options.at(active) : undefined;
    const pickActive = () => { if (active >= 0 && option && !option.disabled) pick(option.value); };
    switch (event.key) {
      case "ArrowDown": case "ArrowUp": case "PageDown": case "PageUp": {
        const by = (event.key.startsWith("Page") ? 10 : 1) * (event.key.endsWith("Down") ? 1 : -1);
        if (open) move(Math.max(0, Math.min(active + by, last)));
        else show();
        break;
      }
      case "Home": move(0); break;
      case "End": move(last); break;
      case "Enter": case " ":
        if (open) pickActive();
        else show();
        break;
      case "Tab": return pickActive();
      default: return typeAhead(event);
    }
    event.preventDefault();
  };
  return { open, active, setActive, show, close, pick, keyDown };
}

function Selection({ option, placeholder, variant }: { option?: SelectOption<string>; placeholder: string; variant?: "text" }) {
  if (!option) return <span className="selectPlaceholder"><Text tag="span" variant="body-md/normal" color="currentColor" lineClamp={1}>{placeholder}</Text></span>;
  return <span className="selectValue">{option.prefix}
    <Text tag="span" variant={variant ? "body-md/medium" : "body-md/normal"} color={variant ? "text-default" : "text-strong"} lineClamp={1} className="singleSelectOption">{option.label}</Text></span>;
}

export function Select<V extends string>({ options, value, onChange, onClear, placeholder = t("A+pfVR"), disabled = false, fullWidth = true, position = "bottom",
  maxVisibleItems, variant, className, ...aria }: SelectProps<V>) {
  const id = useId();
  const field = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const { open, active, setActive, show, close, pick, keyDown } = useSelectList(id, options, value, onChange);
  const selected = options.find((option) => option.value === value);
  const refs = useMemo(() => [field, layer], []);
  useClickOutside(refs, close, open);
  useEscapeLayer(close, open);
  return <div ref={field} className={cx("selectFieldContainer", fullWidth && "fullWidth", variant && "selectText", className)} data-mana-component="select">
    <InputWrapper disabled={disabled} className={cx("selectField", open && "isFocused")}>
      <button ref={button} type="button" className="selectButton" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined} aria-label={aria["aria-label"]} disabled={disabled}
        onClick={open ? close : show} onKeyDown={keyDown}><Selection option={selected} placeholder={placeholder} variant={variant} /></button>
      {onClear && value != null && <button type="button" className="selectClear" disabled={disabled} aria-label={t("VkKicb")}
        onClick={() => { close(); onClear(); button.current?.focus(); }}><CircleXIcon size="xs" /></button>}
      <span className="selectChevron" aria-hidden><ChevronLargeDownIcon className={cx("selectChevronIcon", open && "isOpen")} size="refresh_sm" /></span>
    </InputWrapper>
    {open && <AnchoredLayer target={field} layerRef={layer} position={position} align="start" spacing={4} clampHeight>
      {() => <ListBox id={id} options={options} selected={selected ? [selected.value] : []} active={active} onPick={pick} onHover={setActive}
        width={field.current?.offsetWidth ?? 0} maxVisibleItems={maxVisibleItems} />}
    </AnchoredLayer>}
  </div>;
}
