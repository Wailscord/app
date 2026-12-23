import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { CheckmarkSmallBoldIcon, ChevronSmallDownIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { AnchoredLayer, useClickOutside, useEscapeLayer } from "./layer/Layer";
import { InputWrapper } from "./TextInput";
import { Text } from "./Text";
import { cx } from "./cx";
import "./select.css";

export interface SelectOption<V extends string> {
  value: V;
  label: ReactNode;
  disabled?: boolean;
  heading?: ReactNode;
}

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
  "aria-label"?: string;
  className?: string;
}

function SelectList<V extends string>({ id, options, value, active, onPick, onHover, width, maxVisibleItems }: { id: string; options: SelectOption<V>[]; value: V | null | undefined; active: number; onPick: (v: V) => void; onHover: (i: number) => void; width: number; maxVisibleItems?: number }) {
  const maxHeight = maxVisibleItems && `min(var(--reference-position-layer-max-height, 320px), calc(${maxVisibleItems} * var(--select-option-height) + 10px))`;
  return (
    <div className="selectDropdown" style={{ width, maxHeight }}>
      <div className="listBox scroller-base scroller-thin" role="listbox" id={id} tabIndex={-1}>
        {options.map((o, i) => (
          <Fragment key={o.value}>
          {o.heading != null && <Text variant="body-xs/semibold" color="text-strong" className="listBoxHeading" role="presentation">{o.heading}</Text>}
          <div
            id={`${id}-${i}`}
            role="option"
            aria-selected={o.value === value}
            aria-disabled={o.disabled || undefined}
            data-focus-visible={i === active || undefined}
            className="listBoxItem"
            onMouseEnter={() => onHover(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={o.disabled ? undefined : () => onPick(o.value)}
          >
            <div className="listBoxItemContent">
              <Text tag="span" variant="body-md/normal" color="text-strong" className="listBoxItemLabel">
                {o.label}
              </Text>
            </div>
            {o.value === value && (
              <div className="listBoxSelectedIcon">
                <CheckmarkSmallBoldIcon size="xs" color="var(--control-brand-foreground-new)" />
              </div>
            )}
          </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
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
        <XSmallIcon size="sm" />
      </button>}
      <span className="selectChevron" aria-hidden><ChevronSmallDownIcon className={cx("selectChevronIcon", open && "isOpen")} size="custom" width={20} height={20} /></span>
    </InputWrapper>
    {open && <AnchoredLayer target={field} layerRef={layer} position="bottom" align="start" spacing={4} clampHeight>
      {() => !items.length ? <div className="selectDropdown selectEmpty" role="status" style={{ width: field.current?.offsetWidth ?? 0 }}>
        <Text variant="body-md/normal" color="text-muted">{query?.trim() ? t("bPKiId", { query: query.trim() }) : t("db85vU")}</Text>
      </div> : <SelectList id={id} options={items} active={active} value={value} onPick={pick} onHover={setActive}
        maxVisibleItems={maxVisibleItems} width={field.current?.offsetWidth ?? 0} />}
    </AnchoredLayer>}
  </div>;
}

function Selection({ label, placeholder }: { label?: ReactNode; placeholder: string }) {
  return label != null
    ? <Text tag="span" variant="body-md/normal" color="text-strong" lineClamp={1} className="singleSelectOption">{label}</Text>
    : <span className="selectPlaceholder"><Text tag="span" variant="body-md/normal" color="currentColor" lineClamp={1}>{placeholder}</Text></span>;
}

export function Select<V extends string>({ options, value, onChange, onClear, placeholder = t("A+pfVR"), disabled = false, fullWidth = true, position = "bottom", maxVisibleItems, className, ...aria }: SelectProps<V>) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const fieldRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);
  const refs = useMemo(() => [fieldRef, layerRef], []);
  useClickOutside(refs, () => setOpen(false), open);
  useEscapeLayer(() => setOpen(false), open);
  const pick = (v: V) => {
    onChange(v);
    setOpen(false);
  };
  const followKeyboard = useRef(false);
  const openList = () => {
    followKeyboard.current = true;
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  useLayoutEffect(() => {
    if (!open || !followKeyboard.current) return;
    followKeyboard.current = false;
    document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, id]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return openList();
      const d = e.key === "ArrowDown" ? 1 : -1;
      followKeyboard.current = true;
      setActive((a) => (a + d + options.length) % options.length);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const o = options.at(active);
      if (open && o != null && !o.disabled) pick(o.value);
      else if (!open) openList();
    }
  };
  return (
    <div ref={fieldRef} className={cx("selectFieldContainer", fullWidth && "fullWidth", className)} data-mana-component="select">
      <InputWrapper disabled={disabled} className={cx("selectField", open && "isFocused")}>
        <button
          type="button"
          className="selectButton"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
          aria-label={aria["aria-label"]}
          disabled={disabled}
          onClick={() => (open ? setOpen(false) : openList())}
          onKeyDown={onKeyDown}
        >
          <Selection label={selected?.label} placeholder={placeholder} />
        </button>
        {onClear && value != null && <button type="button" className="selectClear" disabled={disabled} aria-label={t("VkKicb")}
          onClick={() => { setOpen(false); onClear(); fieldRef.current?.querySelector<HTMLButtonElement>(".selectButton")?.focus(); }}>
          <XSmallIcon size="sm" />
        </button>}
        <span className="selectChevron" aria-hidden>
          <ChevronSmallDownIcon className={cx("selectChevronIcon", open && "isOpen")} size="custom" width={20} height={20} color="currentColor" />
        </span>
      </InputWrapper>
      {open && (
        <AnchoredLayer target={fieldRef} layerRef={layerRef} position={position} align="start" spacing={4} clampHeight>
          {() => <SelectList id={id} options={options} value={value} active={active} onPick={pick} onHover={setActive} width={fieldRef.current?.offsetWidth ?? 0} maxVisibleItems={maxVisibleItems} />}
        </AnchoredLayer>
      )}
    </div>
  );
}
