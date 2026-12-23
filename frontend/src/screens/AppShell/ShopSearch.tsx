import { useEffect, useId, useRef, useState } from "react";
import { TextInput } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { MagnifyingGlassIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";

function suggestions() {
  const keys = [
    "bKvkzB", "U+7iha", "fwKulM", "KqfZhk", "amuakh", "5txfu7", "SxlobC", "bnJVgJ", "Z4b7dI", "M6igKM",
    "qozQ5X", "tu6vgS", "w/OnRT", "+EMTB/", "Ib3xUj", "7DZ2Fj", "cChmCO", "H0zY/q", "+Bo7fD", "o/+isu",
    "MzFZoP", "NKZY+Z", "SM4C+M", "rsvVIs", "kmA+p3", "S+ZC67",
  ] as const;
  const pool = [...keys];
  for (let i = 0; i < 7; i++) {
    const other = i + Math.floor(Math.random() * (pool.length - i));
    [pool[i], pool[other]] = [pool[other], pool[i]];
  }
  return pool.slice(0, 7);
}

export function ShopSearch({ query, submit }: { query: string; submit: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [items] = useState(suggestions);
  const [hint, setHint] = useState(0);
  const [draft, setDraft] = useState(query);
  const [focused, setFocused] = useState(false);
  const [dismissed, dismiss] = useState(false);
  const [index, highlight] = useState(-1);
  const reduced = useReducedMotion();
  const visible = focused && !draft && !dismissed;
  const rotate = !reduced && !focused && !draft;
  useEffect(() => { setDraft(query); }, [query]);
  useEffect(() => {
    if (!rotate) return;
    const timer = setInterval(() => setHint((n) => (n + 1) % items.length), 7000);
    return () => clearInterval(timer);
  }, [items, rotate]);
  function update(value: string) {
    setDraft(value);
    dismiss(false);
    highlight(-1);
  }
  function search(value: string) {
    const term = value.trim();
    update(term);
    submit(term);
  }
  return <div className="shop-search">
    <TextInput size="sm" value={draft} inputRef={input} onChange={update} maxLength={256} autoComplete="off"
      role="combobox" aria-label={t("arz34K")} aria-expanded={visible} aria-autocomplete="list" aria-controls={visible ? id : undefined}
      aria-activedescendant={visible && index >= 0 ? `${id}-${index}` : undefined}
      placeholder={reduced ? t("arz34K") : t("bRwRwX", { option: t(items[hint]) })}
      onFocus={() => { setFocused(true); dismiss(false); }} onBlur={() => { setFocused(false); highlight(-1); }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (visible && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
          event.preventDefault();
          highlight((n) => event.key === "ArrowDown" ? (n + 1) % items.length : n <= 0 ? items.length - 1 : n - 1);
        } else if (visible && event.key === "Escape") {
          event.preventDefault(); event.stopPropagation(); dismiss(true); highlight(-1);
        } else if (event.key === "Enter") {
          event.preventDefault(); search(visible && index >= 0 ? t(items[index]) : draft);
        }
      }}
      trailing={draft ? <button className="shop-search-clear wc-focus-ring" aria-label={t("VkKicb")} onClick={() => {
        update(""); if (query) submit(""); input.current?.focus();
      }}><XSmallIcon size="xs" /></button> : <MagnifyingGlassIcon size="xs" />} />
    {visible && <div className="shop-suggestions">
      <h3 id={`${id}-label`}>{t("eYMbUC")}</h3>
      <div role="listbox" id={id} aria-labelledby={`${id}-label`}>{items.map((key, i) => <button key={key} id={`${id}-${i}`}
        role="option" aria-selected={index === i} tabIndex={-1} onMouseDown={(e) => e.preventDefault()}
        onMouseEnter={() => highlight(i)} onClick={() => search(t(key))}>{t(key)}</button>)}</div>
    </div>}
  </div>;
}
