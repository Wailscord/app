import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Clickable, SearchBar, Text, TextButton, cx } from "@/components/common";
import { announce } from "@/components/common/announce";
import { WindowImage } from "@/components/common/WindowImage";
import { applyHooks, useHasHook, useHookRevision } from "@/extensions/hooks";
import { HeartIcon, SparklesIcon, XSmallIcon } from "@/icons";
import { t, tx, useLocale, type MessageKey } from "@/i18n";
import { isPhone } from "@/platform/phone";
import { emojiImageURL } from "@/markdown";
import { getCurrentUser, getGuild, useCurrentUser, useGuilds } from "@/stores";
import { readJSON, writeJSON } from "@/stores/core";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { usablePackEmoji, useEmojiPacks, usePickerPacks, type EmojiPack, type PackEmoji } from "@/stores/emojiPacks";
import { Button, Spinner, useEscapeLayer } from "@/components/common";
import { NitroWheelIcon } from "@/icons";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { useProto } from "@/views/settings/prefs";
import { BurstGlow, useBurstGlow } from "./BurstGlow";
import { BurstPreview } from "./BurstPreview";
import { EmojiCell } from "./EmojiCell";
import { imageColors } from "./expressionColors";
import { BlockedCell, DragPreview, FavoriteCell, ReorderNotice, useFavoriteKeys, type FavoriteGrid } from "./FavoriteReorder";
import { useReorder } from "./reorder";
import { useFoldMotion } from "./sectionMotion";
import { navigateUnified, UnifiedSearch } from "./UnifiedSearch";
import { EmojiRail, EmojiSectionIcon } from "./EmojiRail";
import { ExpressionUpsell } from "./ExpressionUpsell";
import { NitroPill } from "./NitroPill";
import { EmojiPackBrowser } from "./EmojiPackBrowser";
import { SuperReactionToggle } from "./SuperReactionToggle";
import { dismissPackDiscovery, packBannerHeight, PackDiscoveryBanner, usePackDiscovery } from "./EmojiPackDiscovery";
import { useMemberStore } from "@/stores/member";
import { typingEmojiChoices, usableTypingEmoji } from "@/stores/typingEmoji";
import { frecencyScore } from "@/utils/frecency";
import { showToast } from "@/extensions/registry";
import { emojiURL } from "@/utils";
import {
    DIVERSITY_SURROGATES,
    UNICODE_CATEGORIES,
    allUnicode,
    categoryEmojis,
    customEmoji,
    customEmojiById,
    emojiFrecency,
    emojiName,
    favoriteKey,
    favoriteKeys,
    frecencyKey,
    frequentlyUsed,
    includePacks,
    packEmoji,
    resolveEmojis,
    searchEmojis,
    withTone,
    type PickerEmoji,
} from "./emojiData";
import { layout, move, rowAt, SPACED, type GridSize, type Position, type Row, type Section } from "./emojiGrid";
import { newestEmojis, useTopRow } from "./newEmojis";
import { AddEmojiButton, PickerOptions, saveTone, TONE_NAMES, toneImage, useTone } from "./PickerActions";
import { PickerGridSize } from "./PickerDrawer";
import { ExpressionInspector, GuildGlyph, ListHeader, NitroDivider, PreviewStack } from "./PickerParts";
import { sortExpressions, usePickerPrefs, usePickerRedesign, type SortOrder } from "./pickerRedesign";
import { usePickerQuery } from "./PickerSearch";
import { pinEmojiPack, recordUse, toggleFavoriteEmoji, usePickerSettings, useTopEmojis } from "./pickerSettings";
import { RoleEmojiUpsell, roleEmojiLock } from "./RoleEmojiUpsell";
import { NitroExpiryNotice } from "@/views/nitroSubscription/ExpiryNotice";
import { onReverseTrial } from "@/views/settings/nitroCreditAccess";
import { TrialDivider } from "./TrialDivider";
import "./emojiPicker.css";
import "./pickerRedesign.css";

export type PickedEmoji = {
  id: string | null;
  name: string;
  animated?: boolean;
};

export interface EmojiPickerProps {
  guildId: string | null | undefined;
  channelId: string | null | undefined;
  onSelect(emoji: PickedEmoji): void;
  onClose(): void;
  inTabWrapper?: boolean;
  message?: boolean;
  relatedEmoji?: boolean;
  unicodeOnly?: boolean;
  typingIndicator?: boolean;
  gift?: boolean;
  initialPackId?: string | null;
  reaction?: { burst: boolean; messageId: string; toggle(): void };
  placeholder?: string;
  results?: ReactNode;
  onResultsKeyDown?(event: KeyboardEvent<HTMLDivElement>): void;
}

const CATEGORY_NAMES: Record<string, MessageKey> = {
  recent: "5TvaSm",
  favorites: "y3LQCG",
  people: "GX594D",
  nature: "egIBDH",
  food: "ldm9aY",
  activity: "O783tR",
  travel: "w33hIP",
  objects: "gWm7Mk",
  symbols: "QXMYAb",
  flags: "vvaizu",
};

function isLocked(e: PickerEmoji, guildId: string | null | undefined): boolean {
  if (e.type !== "custom") return false;
  if (e.packId) return getCurrentUser()?.premium_type !== 2;
  return !e.available || roleEmojiLock(e.id, e.guildId, guildId) != null || ((getCurrentUser()?.premium_type ?? 0) === 0 && (e.guildId !== guildId || e.animated));
}

export function pickerLocked(e: PickerEmoji, { guildId, channelId, message }: Pick<EmojiPickerProps, "guildId" | "channelId" | "message">): boolean {
  if (!isLocked(e, guildId)) return false;
  if (!message || e.type !== "custom" || e.packId || !e.available || roleEmojiLock(e.id, e.guildId, guildId) != null) return true;
  return applyHooks("emoji.locked", true, { emoji: e, channelId: channelId ?? undefined });
}

export function useSections(guildId: string | null | undefined, inTabWrapper: boolean, query: string, relatedEmoji: boolean,
  unicodeOnly: boolean, typingIndicator: boolean, packs?: readonly EmojiPack[]) {
  const membership = useMemberStore((s) => typingIndicator && s.v);
  const locale = useLocale();
  const guilds = useGuilds();
  const user = useCurrentUser();
  const premium = (user?.premium_type ?? 0) > 0;
  const trial = !relatedEmoji && !typingIndicator && onReverseTrial(user);
  const settings = usePickerSettings();
  const top = useTopEmojis(inTabWrapper ? guildId : null);
  const tone = useTone();
  const favorites = useMemo(() => favoriteKeys(settings.favoriteEmojis?.emojis ?? []), [settings.favoriteEmojis]);
  const custom = useMemo(() => {
    if (unicodeOnly) return new Map<string, PickerEmoji>();
    if (typingIndicator) return includePacks(typingEmojiChoices(), packs);
    if (!relatedEmoji) return customEmojiById(packs);
    const available = new Map<string, PickerEmoji>();
    const guild = getGuild(guildId);
    if (guild) for (const emoji of guild.emojis) {
      if (emoji.id && emoji.available !== false) available.set(emoji.id, customEmoji(emoji, guild.id));
    }
    return available;
  }, [guilds, guildId, relatedEmoji, unicodeOnly, typingIndicator, membership, packs]);
  const found = useMemo(() => {
    if (query === "") return;
    const history = emojiFrecency();
    const results = searchEmojis(query, [...custom.values(), ...allUnicode()], (k) => (history[k] == null ? null : frecencyScore(history[k])));
    return [{ id: "search", name: t("sMOuuS"), emojis: results.map((e) => withTone(e, tone)) }];
  }, [query, custom, settings, tone, locale]);
  const rail = useMemo(() => {
    const out: Section[] = [];
    const history = emojiFrecency();
    const current = getGuild(guildId);
    if (current != null && inTabWrapper) {
      const added = newestEmojis(current.id, custom);
      const popular = resolveEmojis(top, custom).filter((e) => e.type === "unicode" || e.guildId === guildId && !added.includes(e));
      const emojis = [...popular.slice(0, 9 - added.length), ...added];
      if (emojis.length > 0) out.push({ id: "top", name: t("W6Wi1X", { guildName: current.name }), emojis, added: added.length });
    }
    const saved = resolveEmojis(favorites, custom);
    if (saved.length > 0) out.push({ id: "favorites", name: t(CATEGORY_NAMES.favorites), emojis: saved });
    const recent = frequentlyUsed(history, custom);
    if (recent.length > 0) out.push({ id: "recent", name: t(CATEGORY_NAMES.recent), emojis: recent });
    if (packs) for (const id of settings.pinnedEmojiPacks?.packIds ?? []) {
      const pack = packs.find((p) => p.id === id);
      if (!pack?.available) continue;
      const emojis = pack.emojis.flatMap((e) => custom.get(e.id) ?? []);
      if (emojis.length) out.push({ id: `pack-${id}`, packId: id, name: pack.name,
        emojis, packIcon: pack.representative_emoji_id ?? pack.emojis[0]?.id });
    }
    const servers = custom.size ? guilds.filter((g) => g.emojis.length > 0) : [];
    servers.sort((a, b) => Number(b.id === guildId) - Number(a.id === guildId));
    for (const guild of servers) {
      const emojis = guild.emojis.flatMap((e) => (e.id != null ? custom.get(e.id) : null) ?? []);
      if (emojis.length === 0) continue;
      const locked = trial || !relatedEmoji && !typingIndicator && !premium && (guild.id !== guildId || emojis.every((e) => e.type === "custom" && e.animated));
      out.push({ id: `guild-${guild.id}`, name: guild.name, guildId: guild.id, emojis, locked, trial });
    }
    for (const c of UNICODE_CATEGORIES) out.push({ id: c, name: t(CATEGORY_NAMES[c]), emojis: categoryEmojis(c) });
    if (tone !== 0) for (const section of out) {
      if (section.guildId == null) section.emojis = section.emojis.map((e) => withTone(e, tone));
    }
    return out;
  }, [guildId, guilds, premium, trial, custom, settings, favorites, tone, top, locale, inTabWrapper, relatedEmoji, typingIndicator, packs]);
  return { sections: found ?? rail, rail, favorites, tone };
}

function DiversitySelector({ tone, onChange }: { tone: number; onChange(tone: number): void }) {
  const [open, setOpen] = useState(false);
  const order = [tone, ...[...DIVERSITY_SURROGATES.keys()].filter((i) => i !== tone)];
  const button = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) list.current?.querySelector<HTMLElement>("[role=option]")?.focus(); }, [open]);
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.key === "Escape") {
      setOpen(false);
      button.current?.focus();
    } else if (event.key === "Tab") setOpen(false);
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = event.key === "ArrowDown" ? document.activeElement?.nextElementSibling : document.activeElement?.previousElementSibling;
      if (next instanceof HTMLElement) next.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (event.target instanceof HTMLElement) event.target.click();
    }
  }
  return (
    <div className="diversitySelector">
      <button ref={button} type="button" className="diversitySelectorButton" aria-label={t("2SfnMp", { skinTone: t(TONE_NAMES[tone]) })} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <WindowImage className="diversityEmojiItemImage" src={toneImage(tone)} alt="" />
      </button>
      {open && (
        <div ref={list} className="diversitySelectorOptions" role="listbox" onKeyDown={onKeyDown}>
          {order.map((i) => (
            <div
              key={i}
              role="option"
              aria-selected={i === tone}
              aria-label={t(TONE_NAMES[i])}
              tabIndex={0}
              className="diversityEmojiItem"
              onClick={() => {
                onChange(i);
                setOpen(false);
              }}
            >
              <WindowImage className="diversityEmojiItemImage" src={toneImage(i)} alt="" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function useResultAnnouncement(query: string, found: boolean) {
  const shown = useRef(false);
  useEffect(() => {
    if (!shown.current) { shown.current = true; return; }
    const timer = setTimeout(() => announce(t(found ? "uZ4F2O" : "IxxiKF"), "polite"), 200);
    return () => clearTimeout(timer);
  }, [query, found]);
}

export function Inspector({ emoji, favorite, rank, locked, burst }: {
  emoji: PickerEmoji | null; favorite: boolean; rank?: "popular" | "added"; locked?: boolean; burst?: string;
}) {
  if (emoji == null) return null;
  const src = emoji.type === "custom" ? emojiURL(emoji.id, emoji.animated, 48) : emojiImageURL(emoji.surrogates);
  const guild = emoji.type === "custom" ? getGuild(emoji.guildId) : undefined;
  const pack = emoji.type === "custom" && emoji.packId ? useEmojiPacks.getState().byEmoji.get(emoji.id) : undefined;
  const still = emoji.type === "custom" ? emojiURL(emoji.id, false, 32) : src;
  const image = <WindowImage src={src} alt="" />;
  return <ExpressionInspector title={`:${emojiName(emoji)}:`} favorite={favorite} rank={rank} locked={locked} glow={{ src: still, load: imageColors }}
    graphic={burst ? <BurstPreview key={src} messageId={burst} name={emojiName(emoji)} image={src} still={still}>{image}</BurstPreview> : image}
    source={guild && <GuildGlyph guild={guild} animate />}
    subtitle={guild ? tx("KFW2aY", { guildName: guild.name }) : pack && tx("VEfeux", { packName: <>
      <NitroWheelIcon aria-label={t("leUgZw")} size="custom" width={10} height={10} color="currentColor" /> {pack.name}</> })} />;
}

function ServerToggleIcon({ open, selected }: { open: boolean; selected?: boolean }) {
  return <svg className="serverToggleIcon" viewBox="0 0 32 32" fill="none" stroke="currentColor" aria-hidden>
    {selected && <rect width={32} height={32} rx={16} fill="currentColor" fillOpacity={.1} stroke="none" />}
    <rect x={.5} y={.5} width={31} height={31} rx={15.5} strokeOpacity={.15} />
    <path d={open ? "M10.67 18 16 12.67 21.33 18" : "M10.67 14 16 19.33 21.33 14"} strokeWidth={1.33} strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

function toggled(previous: Set<string>, id: string) {
  const next = new Set(previous);
  if (!next.delete(id)) next.add(id);
  return next;
}

const EXPANDED_KEY = "EmojiStore.expandedSectionsByGuildIds";
const collapsedPath = ["textAndImages", "emojiPickerCollapsedSections"];
const noSections: string[] = [];
const COLLAPSE_IDS: Record<string, string> = { top: "TOP_GUILD_EMOJI", favorites: "FAVORITES", recent: "RECENT", "search-locked": "PREMIUM_UPSELL" };

function collapseId({ id, guildId, packId }: Section) {
  return guildId ?? (packId ? `pack:${packId}` : COLLAPSE_IDS[id] ?? id);
}

function useCollapsed(sections: Section[]) {
  const [saved, save] = useProto(collapsedPath, noSections);
  const collapsed = useMemo(() => new Set(sections.filter((section) => saved.includes(collapseId(section))).map(({ id }) => id)), [sections, saved]);
  function setOpen(sectionId: string, open: boolean) {
    const section = sections.find(({ id }) => id === sectionId);
    if (!section) return;
    const id = collapseId(section), rest = saved.filter((entry) => entry !== id);
    save(open ? rest : [...rest, id]);
  }
  return { collapsed, setOpen, isOpen: (id: string) => !collapsed.has(id) };
}

function emojiAt(row: Row, index: number) {
  return row.toggle && index === row.start + row.count - 1 ? null : row.section.emojis[index];
}

interface EmojiGrid {
  gridId: string;
  size: GridSize;
  search: RefObject<HTMLInputElement | null>;
  scroller: RefObject<HTMLDivElement | null>;
  position: Position | null;
  setPosition(position: Position | null): void;
  columns: number;
  fold: ReturnType<typeof useFoldMotion>;
  expanded: Set<string>;
  scroll(top: number): void;
  setScrollTop(top: number): void;
  active?: Section;
  row?: Row;
  shown: Position | null;
  inspected: PickerEmoji | null;
  visible: Row[];
  total: number;
  lockedOnly: boolean;
  jump(id: string): void;
  toggleRows(id: string): void;
  reveal(position: Position): void;
  navigate(key: string, ctrl: boolean): void;
}

function useSearchFocus(search: React.RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    if (isPhone()) return;
    const frame = requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [search]);
}

function useGridSize(scroller: RefObject<HTMLDivElement | null>, size: GridSize, mounted: boolean) {
  const [height, setHeight] = useState(360);
  const [columns, setColumns] = useState(9);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el == null) return;
    const ro = new ResizeObserver(([entry]) => {
      setHeight(el.clientHeight);
      setColumns(Math.max(1, Math.floor((entry.contentRect.width - size.inset) / size.pitch)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [scroller, size, mounted]);
  return { height, columns };
}

function useActiveDescendant(search: RefObject<HTMLInputElement | null>, gridId: string, selectedId?: string) {
  useLayoutEffect(() => {
    const input = search.current;
    if (input == null) return;
    input.setAttribute("aria-controls", gridId);
    if (selectedId) input.setAttribute("aria-activedescendant", selectedId);
    else input.removeAttribute("aria-activedescendant");
  }, [search, gridId, selectedId]);
}

function useEmojiGrid(sections: Section[], bannerHeight: number, mounted: boolean): EmojiGrid {
  const sectionState = useCollapsed(sections);
  const { collapsed } = sectionState;
  const [expanded, setExpanded] = useState(() => new Set(readJSON<string[]>(EXPANDED_KEY, [])));
  const [position, setPosition] = useState<Position | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const fold = useFoldMotion(scroller, sectionState);
  const gridId = useId();
  const comfortable = useContext(PickerGridSize);
  const size = usePickerRedesign().enabled ? SPACED : comfortable;
  useSearchFocus(search);
  const { height, columns } = useGridSize(scroller, size, mounted);
  const rows = useMemo(() => layout(sections, columns, collapsed, expanded, bannerHeight, size),
    [sections, columns, collapsed, expanded, bannerHeight, size]);
  const active = rows.findLast((r) => r.count === 0 && r.top <= scrollTop + 1)?.section ?? sections[0];
  const row = rows[rowAt(rows, position)];
  const first = rows.find((r) => r.count > 0);
  const shown = row ? position : first ? { sectionId: first.section.id, index: 0 } : null;
  const inspected = shown && emojiAt(row ?? first, shown.index);
  const headers = rows.filter((r) => r.count === 0);
  const last = headers.at(-1);
  const total = last == null ? 0 : last.top + last.span + size.end;
  const visible = rows.filter((r) => r.top + (r.span || r.height) > scrollTop - 200 && r.top < scrollTop + height + 200);
  const lockedOnly = headers.every((r) => r.section.locked || r.top + r.span <= scrollTop || r.top >= scrollTop + height);
  const selectedId = position && visible.includes(row) ? `${gridId}-${position.sectionId}-${position.index}` : undefined;
  useActiveDescendant(search, gridId, selectedId);

  function scroll(top: number) {
    if (scroller.current == null) return;
    scroller.current.scrollTop = top;
    setScrollTop(scroller.current.scrollTop);
  }

  function jump(id: string) {
    setPosition({ sectionId: id, index: 0 });
    const target = rows.find((r) => r.section.id === id);
    if (target && collapsed.has(id)) sectionState.setOpen(id, true);
    scroll(target?.top ?? 0);
    if (!isPhone()) search.current?.focus();
  }

  function toggleRows(id: string) {
    const next = toggled(expanded, id);
    setExpanded(next);
    writeJSON(EXPANDED_KEY, [...next]);
    if (!next.has(id)) jump(id);
    setPosition({ sectionId: id, index: columns * 3 - 1 });
  }

  function reveal(next: Position) {
    const target = rows[rowAt(rows, next)];
    if (!target) return;
    if (target.top < scrollTop + size.header) scroll(target.top - size.header);
    else if (target.top + target.height > scrollTop + height) scroll(target.top + target.height - height);
  }

  function navigate(key: string, ctrl: boolean) {
    const next = move(rows, position, key, ctrl);
    if (next == null) return;
    setPosition(next);
    reveal(next);
    search.current?.focus({ preventScroll: true });
  }

  return { gridId, size, columns, search, scroller, position, setPosition, fold, expanded, scroll, setScrollTop, active, row, shown, inspected, visible, total, lockedOnly, jump, toggleRows, reveal, navigate };
}

interface EmojiRowsProps {
  banner?: React.ReactNode;
  removePack(id: string): void;
  grid: EmojiGrid;
  reorder?: FavoriteGrid;
  locked(emoji: PickerEmoji): boolean;
  favorites: Set<string>;
  unseen(id: string): boolean;
  onHover(name: string): void;
  activate(row: Row, index: number, alt: boolean, shift: boolean): void;
}

const favoriteHint = "hotspot:FAVORITE_EMOJI_TOOLTIP";

function NewEmojiFrame({ row, size, top, unseen }: { row: Row; size: GridSize; top: number; unseen(id: string): boolean }) {
  const { emojis, added = 0 } = row.section;
  const fresh = emojis.slice(row.start, row.start + row.count).map((emoji, index) =>
    row.start + index >= emojis.length - added && emoji.type === "custom" && unseen(emoji.id));
  const first = fresh.indexOf(true), count = fresh.filter(Boolean).length;
  if (!count) return null;
  const { cell, inset, pitch } = size;
  return <div className="newEmojiFrame" aria-hidden style={{ top, height: cell, insetInlineStart: inset + first * pitch, width: (count - 1) * pitch + cell }}>
    <div className="newEmojiBadge" style={{ width: cell }}>
      <SparklesIcon size="custom" width={12} height={12} color="currentColor" />
      <Text tag="span" variant="body-xs/semibold" color="text-overlay-light">{t("y2b7CA")}</Text>
    </div>
  </div>;
}

export function EmojiThumbnail({ emoji }: { emoji: PickerEmoji }) {
  return <WindowImage src={emoji.type === "custom" ? emojiURL(emoji.id, false, 48) : emojiImageURL(emoji.surrogates)} alt="" />;
}

function SectionTitle({ grid, section, removePack }: Pick<EmojiRowsProps, "grid" | "removePack"> & { section: Section }) {
  const { fold, position, setPosition, active } = grid;
  const { id, packId, name } = section;
  return <ListHeader name={name} icon={<EmojiSectionIcon section={section} size={16} />} open={fold.isOpen(id)} phase={fold.phase(id)} locked={section.locked} stuck={active === section}
    preview={<PreviewStack framed total={section.emojis.length} items={section.emojis.slice(0, 3).map((emoji) => <EmojiThumbnail key={favoriteKey(emoji)} emoji={emoji} />)} />}
    onToggle={() => {
      fold.toggle(id);
      if (position?.sectionId === id) setPosition(null);
    }}>
    {packId && <TextButton className="emojiPackRemove" variant="secondary" textVariant="body-sm/medium" aria-label={`${t("2zxYCx")} ${name}`}
      onClick={() => removePack(packId)}>{t("2zxYCx")}</TextButton>}
  </ListHeader>;
}

function useFavoritePulse(favorites: Set<string>) {
  const [pulse, setPulse] = useState("");
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function start(cell: string, emoji: PickerEmoji) {
    if (favorites.has(favoriteKey(emoji))) return;
    clearTimeout(timer.current);
    setPulse(cell);
    timer.current = window.setTimeout(() => setPulse(""), 300);
  }
  return { pulse, start };
}

function EmojiRows(props: EmojiRowsProps) {
  const { grid, reorder, locked, favorites, unseen, activate, banner, removePack, onHover } = props;
  const { gridId, size, scroller, shown, setPosition, expanded, visible, total, setScrollTop, fold } = grid;
  const redesign = usePickerRedesign().enabled;
  const trial = onReverseTrial(useCurrentUser());
  const [hint, setHint] = useState(() => !readJSON(favoriteHint, false));
  const { pulse, start } = useFavoritePulse(favorites);
  const decorated = useHasHook("emoji.cell");
  useHookRevision();
  useEffect(() => () => writeJSON(favoriteHint, true), []);
  function renderCell(r: Row, index: number) {
    const { section } = r, { id } = section;
    const emoji = emojiAt(r, index);
    const selected = shown?.sectionId === id && shown.index === index;
    const open = expanded.has(id);
    const label = emoji ? `:${emojiName(emoji)}:` : t(open ? "/K2RDH" : "NZI2Zk");
    const cellId = `${gridId}-${id}-${index}`;
    const inspect = () => {
      if (useReorder.getState().drag) return;
      onHover(label);
      if (!selected) setPosition({ sectionId: id, index });
    };
    const select = (event: MouseEvent) => {
      setHint(false);
      if (emoji && event.altKey) start(cellId, emoji);
      activate(r, index, event.altKey, event.shiftKey);
    };
    if (!emoji) return <li key="toggle" role="gridcell" aria-selected={selected}>
      <button type="button" id={cellId} className="emojiItem serverToggle" aria-label={label} aria-expanded={open} onMouseMove={inspect} onFocus={inspect} onClick={select}>
        <ServerToggleIcon open={open} selected={selected} />
      </button>
    </li>;
    const blocked = locked(emoji);
    const cell = {
      id: cellId, emoji, locked: blocked, lockShown: blocked && !section.locked, favorite: favorites.has(favoriteKey(emoji)), inspected: selected, pulse: pulse === cellId, hint,
      attributes: decorated ? applyHooks("emoji.cell", {}, { emoji, id: favoriteKey(emoji), section: id }) : undefined,
      onInspect: inspect, onSelect: select, onFavorite: () => activate(r, index, true, false),
    };
    if (!redesign || blocked || id === "search") return <EmojiCell key={index} {...cell} />;
    if (id !== "favorites") return <BlockedCell key={index} reason="outside" {...cell} />;
    return reorder ? <FavoriteCell key={index} index={index} grid={reorder} {...cell} /> : <BlockedCell key={index} reason="sort" {...cell} />;
  }
  function renderSection(header: Row) {
    const { section, footer } = header;
    return <div key={section.id} role="rowgroup" data-fold={section.id} data-phase={fold.phase(section.id)} className={cx("emojiSection", section.locked && "pickerLocked")} style={{ top: header.top, height: header.span }}>
      {section.id !== "search" && <SectionTitle grid={grid} section={section} removePack={removePack} />}
      {visible.map((r) => r.section === section && r.count > 0 && <ul key={r.start} className="emojiListRow" role="row"
        style={{ top: r.top - header.top, height: r.height, gridAutoColumns: size.cell }}>
        {Array.from({ length: r.count }, (_, column) => renderCell(r, r.start + column))}
      </ul>)}
      {visible.map((r) => r.section === section && r.count > 0 && section.added ? <NewEmojiFrame key={`new-${r.start}`} row={r} size={size} top={r.top - header.top} unseen={unseen} /> : null)}
      {footer && <div className="emojiSectionFooter" data-fold-end>{trial && footer === "top" ? <TrialDivider /> : <NitroDivider bottom={footer === "bottom"} />}</div>}
    </div>;
  }
  return <div id={gridId} ref={scroller} className="emojiList scroller-base scroller-thin" role="grid" aria-label={t("Xu3wE3")} onMouseLeave={() => onHover("")} onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}>
    <div style={{ height: total, position: "relative" }}>
      {banner}
      {visible.map((r) => r.count === 0 && renderSection(r))}
    </div>
  </div>;
}

function viewNitro(close: () => void) {
  close();
  openNitroPurchase();
}

type EmojiChoice = Pick<EmojiPickerProps, "guildId" | "channelId" | "message" | "onSelect" | "onClose" | "relatedEmoji" | "typingIndicator">;

function selectPackItem(emoji: PickerEmoji, props: EmojiChoice, alt: boolean, shift: boolean) {
  if (emoji.type !== "custom" || !emoji.packId || !usablePackEmoji(emoji.id, true)) return;
  if (alt) { toggleFavoriteEmoji(emoji); return; }
  if (!props.typingIndicator && !usablePackEmoji(emoji.id)) return viewNitro(props.onClose);
  if (!props.typingIndicator) recordUse(emoji);
  props.onSelect({ id: emoji.id, name: emoji.name, animated: emoji.animated });
  if (!shift || props.typingIndicator) props.onClose();
}

interface EmojiOffers { role(guildId: string): void; nitro(): void }
export function chooseEmoji(emoji: PickerEmoji, props: EmojiChoice, favorite: boolean, alt: boolean, shift: boolean, offer: EmojiOffers): boolean {
  const { guildId, relatedEmoji, typingIndicator } = props;
  if (emoji.type === "custom" && emoji.packId) {
    selectPackItem(emoji, props, alt, shift);
    return alt || shift;
  }
  const locked = !relatedEmoji && !typingIndicator && pickerLocked(emoji, props);
  if (alt) {
    if (!locked || favorite) toggleFavoriteEmoji(emoji);
    return true;
  }
  if (locked && emoji.type === "custom" && emoji.available) {
    const lock = roleEmojiLock(emoji.id, emoji.guildId, guildId);
    if (lock === "offer") offer.role(emoji.guildId);
    else if (!lock) offer.nitro();
    return false;
  }
  if (locked || (typingIndicator && emoji.type === "custom" && !usableTypingEmoji(emoji.id))) return false;
  if (!relatedEmoji && !typingIndicator) recordUse(emoji);
  props.onSelect(emoji.type === "custom" ? { id: emoji.id, name: emoji.name, animated: emoji.animated } : { id: null, name: emoji.surrogates });
  if (shift && !relatedEmoji && !typingIndicator) return true;
  props.onClose();
  return false;
}

interface PickerOffer { guildId?: string }
function LockedEmojiOffer({ offer: { guildId }, onClose, onLeave }: { offer: PickerOffer; onClose(): void; onLeave(): void }) {
  return guildId ? <RoleEmojiUpsell guildId={guildId} onClose={onClose} onLeave={onLeave} /> :
    <ExpressionUpsell title={t("0+11FF")} text={t("dURIzS")} graphic="emoji" close={onClose} buy={() => viewNitro(onLeave)} />;
}

function FavoriteTip() {
  const favorites = usePickerSettings().favoriteEmojis?.emojis;
  const shown = useDiscoveryContent(DiscoveryContent.EMOJI_PICKER_FAVORITE_EMOJIS_TIP, !favorites?.length);
  if (!shown) return null;
  return <div className="emojiFavoriteTip">
    <HeartIcon size="custom" width={24} height={16} color="currentColor" className="emojiFavoriteTip-heart" />
    <Text variant="body-xs/normal" className="emojiFavoriteTip-text">{t("xdRf69")}</Text>
    <Clickable className="emojiFavoriteTip-close" aria-label={t("WAI6xu")} onClick={() => void dismissDiscoveryContent(DiscoveryContent.EMOJI_PICKER_FAVORITE_EMOJIS_TIP)
      .catch(() => showToast(t("F8FvUy"), { kind: "error" }))}><XSmallIcon size="custom" width={14} height={14} color="currentColor" /></Clickable>
  </div>;
}

type GridProps = EmojiPickerProps & { packs?: readonly EmojiPack[]; pane?: ReactNode; glow?: boolean; onBrowse(): void; onLeavePacks(): void };

export function EmojiPicker(props: EmojiPickerProps) {
  const { inTabWrapper, relatedEmoji, unicodeOnly, gift, initialPackId } = props;
  const catalog = usePickerPacks(!relatedEmoji && !unicodeOnly && !gift);
  const [target, setTarget] = useState(initialPackId);
  const show = !!catalog && target !== undefined;
  const back = () => setTarget(undefined);
  const redesign = usePickerRedesign().enabled;
  const glow = useBurstGlow(redesign && !!props.reaction?.burst);
  const burst = glow ?? props.reaction?.burst;
  return <div data-burst={glow} className={cx("emojiPickerWrapper", redesign && "pickerChrome", inTabWrapper && "emojiPickerHasTabWrapper", burst && "isBurstReactionPicker")}>
    {show && !redesign ? <div className="emojiPicker">
      <PackPane catalog={catalog} targetId={target ?? undefined} back={back} picker={props} />
    </div> : <PickerGrid {...props} glow={!!glow} packs={catalog?.packs} onBrowse={() => setTarget(null)} onLeavePacks={back}
      pane={show && <PackPane inline catalog={catalog} targetId={target ?? undefined} back={back} picker={props} />} />}
  </div>;
}

function PackPane({ catalog, targetId, inline, back, picker }: {
  catalog: NonNullable<ReturnType<typeof usePickerPacks>>; targetId?: string; inline?: boolean; back(): void; picker: EmojiPickerProps;
}) {
  const settings = usePickerSettings();
  const favorites = useMemo(() => favoriteKeys(settings.favoriteEmojis?.emojis ?? []), [settings.favoriteEmojis]);
  const empty = !catalog.packs.length;
  useEscapeLayer(back, empty);
  if (empty) return <div className="emojiPackState">
    {catalog.status === "failed" ? <div role="alert">{t("+XstB0")}</div> : catalog.status === "ready" ? t("FVJt+8") : <Spinner aria-label={t("pfChQr")} />}
    <Button size="small" variant="secondary" onClick={back}>{t("Nwj3fK")}</Button>
  </div>;
  function select(emoji: PackEmoji, alt: boolean, shift: boolean) {
    const pack = catalog.byEmoji.get(emoji.id);
    if (pack && catalog === useEmojiPacks.getState()) selectPackItem(packEmoji(emoji, pack.id), picker, alt, shift);
  }
  return <EmojiPackBrowser packs={catalog.packs} inline={inline} targetId={targetId} favorites={favorites} onBack={back}
    pinned={settings.pinnedEmojiPacks?.packIds ?? []} onPin={pinEmojiPack} onSelect={select} onNitro={() => viewNitro(picker.onClose)} />;
}

function arrange(section: Section, locked: (emoji: PickerEmoji) => boolean, premium: boolean): Section | Section[] {
  if (section.id === "top") return section;
  const ready: PickerEmoji[] = [], blocked: PickerEmoji[] = [];
  for (const emoji of section.emojis) (locked(emoji) ? blocked : ready).push(emoji);
  if (!blocked.length) return section.locked && !section.trial ? { ...section, locked: false } : section;
  if (section.id !== "search") return { ...section, emojis: ready.concat(blocked) };
  const nitro: Section = { id: "search-locked", name: t("pAF6xE"), emojis: blocked, locked: !premium };
  return ready.length ? [{ ...section, emojis: ready }, nitro] : nitro;
}

function sortSection(section: Section, order: SortOrder): Section {
  if (section.id === "top" || section.id === "search") return section;
  const history = emojiFrecency();
  return { ...section, emojis: sortExpressions(section.emojis, order, {
    id: (emoji) => emoji.type === "custom" ? emoji.id : undefined, name: emojiName, usage: (emoji) => history[frecencyKey(emoji)],
  }) };
}

function useArrangedSections(sections: Section[], { message, guildId, channelId, relatedEmoji, typingIndicator, unicodeOnly }: EmojiPickerProps) {
  const premium = (useCurrentUser()?.premium_type ?? 0) > 0;
  const revision = useHookRevision();
  const redesign = usePickerRedesign().enabled;
  const sort = usePickerPrefs((state) => state.sort);
  const order = redesign && !relatedEmoji && !unicodeOnly ? sort : "default";
  const arranged = useMemo(() => {
    const sorted = order === "default" ? sections : sections.map((section) => sortSection(section, order));
    return relatedEmoji || typingIndicator ? sorted :
      sorted.flatMap((section) => arrange(section, (emoji) => pickerLocked(emoji, { message, guildId, channelId }), premium));
  }, [sections, order, message, guildId, channelId, relatedEmoji, typingIndicator, premium, revision]);
  return { sections: arranged, movable: redesign && order === "default" };
}

function useFavoriteGrid(grid: EmojiGrid, sections: Section[], movable: boolean, locked: (emoji: PickerEmoji) => boolean): FavoriteGrid | undefined {
  const emojis = movable && sections.find(({ id }) => id === "favorites")?.emojis;
  if (!emojis) return;
  const blocked = emojis.findIndex(locked);
  return { emojis, count: blocked < 0 ? emojis.length : blocked, columns: grid.columns, size: grid.size, scroller: grid.scroller.current,
    reveal: (index) => grid.reveal({ sectionId: "favorites", index }) };
}

function useSectionJump(query: string, clear: () => void, jump: (id: string) => void) {
  const [pending, setPending] = useState<string>();
  useLayoutEffect(() => {
    if (!pending || query) return;
    setPending(undefined);
    jump(pending);
  }, [pending, query, jump]);
  return (id: string) => {
    if (!query) return jump(id);
    setPending(id);
    clear();
  };
}

interface PickerKeys {
  grid: EmojiGrid;
  query: string;
  activate(row: Row, index: number, alt: boolean, shift: boolean): void;
}

function handlePickerKey(event: KeyboardEvent<HTMLDivElement>, { grid, query, activate }: PickerKeys) {
  const { search, position, row } = grid;
  const inSearch = event.target === search.current;
  if (!inSearch && !(event.target instanceof Element && event.target.closest(".emojiItem"))) return;
  if (event.key === "Enter" || (!inSearch && event.key === " ")) {
    event.preventDefault();
    event.stopPropagation();
    const at = position && row ? { row, index: position.index } : query ? { row: grid.visible.find((r) => r.count > 0), index: 0 } : undefined;
    if (at?.row && !event.repeat) activate(at.row, at.index, event.altKey, event.shiftKey);
    return;
  }
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
  if (inSearch && query && !event.ctrlKey && (event.key === "Home" || event.key === "End")) return;
  event.preventDefault();
  event.stopPropagation();
  grid.navigate(event.key, event.ctrlKey || event.metaKey);
}

interface PickerHeaderProps {
  picker: GridProps;
  search: RefObject<HTMLInputElement | null>;
  query: string;
  change(value: string): void;
  hovered: string;
  tone: number;
  custom: boolean;
  searching: boolean;
  focusSearch(): void;
}

function PickerHeader({ picker, search, query, change, hovered, tone, custom, searching, focusSearch }: PickerHeaderProps) {
  const { reaction, placeholder, guildId, onClose, inTabWrapper, relatedEmoji, unicodeOnly, gift } = picker;
  const redesign = usePickerRedesign().enabled;
  const tabbed = inTabWrapper && !relatedEmoji;
  const fallback = placeholder ?? t(reaction ? reaction.burst ? "h7ES+n" : "6any2A" : "KgK5qg");
  const actions = <>
    {!redesign ? !gift && <DiversitySelector tone={tone} onChange={saveTone} /> : !tabbed && <PickerOptions tones sort={!relatedEmoji && !unicodeOnly} />}
    {custom && !(redesign && tabbed) && <AddEmojiButton compact={redesign} guildId={guildId} close={onClose} />}
  </>;
  return <div className="emojiPickerHeader">
    {gift && <div className="emojiPickerLead">
      <Text variant="body-md/semibold">{t("Hl2Ige")}</Text>
      <Text variant="body-sm/normal">{t("stGFA3")}</Text>
    </div>}
    <SearchBar query={query} inputRef={search} onChange={change} size="md" autoFocus={!isPhone()} aria-label={t("tCauZX")} placeholder={hovered || fallback} />
    {reaction && <SuperReactionToggle burst={reaction.burst} onClose={onClose} toggle={() => { reaction.toggle(); focusSearch(); }} />}
    {redesign && reaction ? <div className="headerFolding" data-folded={searching} inert={searching}><div>{actions}</div></div> : actions}
  </div>;
}

function GridInspector({ grid, favorites, rank, locked, burst }: {
  grid: EmojiGrid; favorites: Set<string>; rank?: "popular" | "added"; locked(emoji: PickerEmoji): boolean; burst?: string;
}) {
  const { inspected, shown, row, expanded } = grid;
  if (inspected) return <Inspector emoji={inspected} favorite={favorites.has(favoriteKey(inspected))} rank={rank} locked={locked(inspected)} burst={burst} />;
  if (!shown || !row) return null;
  const open = expanded.has(row.section.id);
  return <ExpressionInspector title={t(open ? "/K2RDH" : "NZI2Zk")} graphic={<ServerToggleIcon open={open} />} />;
}

function ReactionResults({ picker: { guildId, channelId, reaction, onSelect, onClose }, query }: { picker: GridProps; query: string }) {
  return <UnifiedSearch primary="emoji" scoped reaction burst={reaction?.burst ? reaction.messageId : undefined} query={query} guildId={guildId} channelId={channelId ?? ""}
    onSelectEmoji={onSelect} onClose={onClose} />;
}

function PickerBody({ picker: { glow, pane, onClose }, reorder, children }: { picker: GridProps; reorder?: FavoriteGrid; children: ReactNode }) {
  const redesign = usePickerRedesign().enabled;
  return <div className="bodyWrapper">
    {glow && <div className="burstGlowBack" aria-hidden><span /></div>}
    <div inert={!!pane}>
      <NitroExpiryNotice onClose={onClose} />
      <FavoriteTip />
    </div>
    <div className="emojiPickerListWrapper" inert={!!pane}>{children}</div>
    {redesign && !pane && <ReorderNotice />}
    {reorder && <DragPreview scroller={reorder.scroller} />}
    {pane && <div className="emojiPacksOverlay">{pane}</div>}
  </div>;
}

function PickerGrid(props: GridProps) {
  const { guildId, onClose, inTabWrapper = false, relatedEmoji = false, unicodeOnly = false, typingIndicator = false, packs, pane, reaction } = props;
  const [query, setQuery] = usePickerQuery();
  const redesign = usePickerRedesign().enabled;
  const searching = redesign && !!reaction && query.trim() !== "";
  const results = props.results ?? (searching && <ReactionResults picker={props} query={query.trim()} />);
  const discovery = usePackDiscovery(!!packs && !query);
  const { sections: found, rail, favorites, tone } = useSections(guildId, inTabWrapper, results ? "" : query, relatedEmoji, unicodeOnly, typingIndicator, packs);
  const { sections, movable } = useArrangedSections(found, props);
  const [hovered, setHovered] = useState("");
  const locked = (emoji: PickerEmoji) => !relatedEmoji && !typingIndicator && pickerLocked(emoji, props);
  const [offer, setOffer] = useState<PickerOffer>();
  const offers = { role: (guildId: string) => setOffer({ guildId }), nitro: () => setOffer({}) };
  const grid = useEmojiGrid(sections, discovery ? packBannerHeight : 0, !results);
  const { search, setPosition, active, scroll } = grid;
  const reorder = useFavoriteGrid(grid, sections, movable, locked);
  const reorderKeys = useFavoriteKeys(reorder, grid.position?.sectionId === "favorites" ? grid.position.index : undefined);
  const premium = (useCurrentUser()?.premium_type ?? 0) > 0;
  const custom = !relatedEmoji && !unicodeOnly && !typingIndicator && !props.gift;
  const lockedOnly = custom && !premium && !query && sections.length > 0 && grid.lockedOnly;
  const empty = query !== "" && !sections.some((s) => s.emojis.length > 0);
  useResultAnnouncement(query, !empty);
  const listed = query ? rail : sections;
  const { rank, unseen } = useTopRow(guildId, sections, grid.shown);
  function browse() {
    if (discovery) dismissPackDiscovery();
    props.onBrowse();
  }
  function focusSearch() { if (!isPhone()) search.current?.focus({ preventScroll: true }); }
  function change(value: string) {
    props.onLeavePacks();
    setQuery(value);
    setHovered("");
    setPosition(null);
    scroll(0);
  }
  const jump = useSectionJump(results ? "" : query, () => change(""), grid.jump);

  function activate(r: Row, index: number, alt: boolean, shift: boolean) {
    const emoji = emojiAt(r, index);
    if (emoji == null) {
      grid.toggleRows(r.section.id);
      focusSearch();
    } else if (chooseEmoji(emoji, props, favorites.has(favoriteKey(emoji)), alt, shift, offers)) {
      focusSearch();
      requestAnimationFrame(focusSearch);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    reorderKeys(event);
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
    if (event.key === "Escape") return offer ? setOffer(undefined) : onClose();
    if (!offer) handlePickerKey(event, { grid, query, activate });
  }

  return (
      <div className="emojiPicker" id={inTabWrapper && !relatedEmoji ? "emoji-picker-tab-panel" : undefined} role="tabpanel" aria-label={props.gift ? t("Hl2Ige") : undefined} data-searching={searching}
        onKeyDown={searching ? navigateUnified : results ? props.onResultsKeyDown : onKeyDown}>
        {props.glow && <BurstGlow />}
        <PickerHeader picker={props} search={search} query={query} change={change} hovered={hovered} tone={tone} custom={custom} searching={searching} focusSearch={focusSearch} />
        {!results && <EmojiRail sections={listed} active={query || pane ? -1 : listed.findIndex((s) => s.id === active?.id)}
          onJump={(i) => { props.onLeavePacks(); jump(listed[i].id); }} discovery={discovery} browsing={!!pane} onBrowse={packs ? browse : undefined} />}
        {results || <PickerBody picker={props} reorder={reorder}>
          {empty && <div className="pickerNoResults"><Text variant="body-md/normal" color="text-muted">{t("IxxiKF")}</Text></div>}
          <EmojiRows grid={grid} reorder={reorder} locked={locked} favorites={favorites} unseen={unseen} activate={activate} onHover={setHovered}
            removePack={(id) => { focusSearch(); pinEmojiPack(id, false); }}
            banner={discovery && <PackDiscoveryBanner onView={browse} onDismiss={() => { focusSearch(); dismissPackDiscovery(); }} />} />
          {custom && !premium && <NitroPill text="gMVjeS" visible={lockedOnly} onOpen={() => viewNitro(onClose)} />}
        </PickerBody>}
        {!results && !pane && <GridInspector grid={grid} favorites={favorites} rank={rank} locked={locked} burst={redesign && reaction?.burst ? reaction.messageId : undefined} />}
        {offer && <LockedEmojiOffer offer={offer} onClose={() => { setOffer(undefined); focusSearch(); }} onLeave={onClose} />}
      </div>
  );
}
