import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Clickable, ContextMenu, SearchBar, Text, Tooltip, cx, openContextMenu, type MenuEntry } from "@/components/common";
import { announce } from "@/components/common/announce";
import { WindowImage } from "@/components/common/WindowImage";
import type { EmojiContext } from "@/extensions/api";
import { applyHooks, useHasHook, useHookRevision } from "@/extensions/hooks";
import { useExtensionMenuItems } from "@/extensions/Slot";
import { BicycleIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, ClockIcon, FireIcon, FlagIcon, FoodIcon, GameControllerIcon, HeartIcon, IdIcon, LinkIcon, LockIcon, NatureIcon, ObjectIcon, ReactionIcon, SparklesIcon, StarIcon, StarOutlineIcon, XSmallIcon, type IconProps } from "@/icons";
import { t, tx, useLocale, type MessageKey } from "@/i18n";
import { isPhone } from "@/platform/phone";
import { emojiImageURL } from "@/markdown";
import { getCurrentUser, getGuild, setting, useCurrentUser, useGuilds, useUserSetting } from "@/stores";
import { readJSON, writeJSON } from "@/stores/core";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { usablePackEmoji, useEmojiPacks, usePickerPacks, type EmojiPack, type PackEmoji } from "@/stores/emojiPacks";
import { Button, Spinner, useEscapeLayer } from "@/components/common";
import { NitroWheelIcon } from "@/icons";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { openEmojiStudio } from "./EmojiStudio";
import { ExpressionUpsell } from "./ExpressionUpsell";
import { NitroPill } from "./NitroPill";
import { EmojiPackBrowser } from "./EmojiPackBrowser";
import { SuperReactionToggle } from "./SuperReactionToggle";
import { dismissPackDiscovery, packBannerHeight, PackDiscoveryBanner, usePackDiscovery } from "./EmojiPackDiscovery";
import { useMemberStore } from "@/stores/member";
import { typingEmojiChoices, usableTypingEmoji } from "@/stores/typingEmoji";
import { frecencyScore } from "@/utils/frecency";
import { snowflake } from "@/utils/snowflake";
import { showToast } from "@/extensions/registry";
import { updateUserSettings } from "@/stores/actions";
import { isDeveloperMode } from "@/stores/userSettings";
import { copyText } from "@/views/menus/shared";
import { EMOJI_MIME_TYPES } from "@/stores/actions/guildEmoji";
import { emojiURL, guildIconURL } from "@/utils";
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
    frequentlyUsed,
    includePacks,
    packEmoji,
    resolveEmojis,
    searchEmojis,
    toneIndex,
    withTone,
    type PickerEmoji,
} from "./emojiData";
import { HEADER, layout, move, rowAt, type Position, type Row, type Section } from "./emojiGrid";
import { newestEmojis, useTopRow } from "./newEmojis";
import { PickerCellSize } from "./PickerDrawer";
import { usePickerQuery } from "./PickerSearch";
import { pinEmojiPack, recordUse, toggleFavoriteEmoji, usePickerSettings, useTopEmojis } from "./pickerSettings";
import { RoleEmojiUpsell, roleEmojiLock } from "./RoleEmojiUpsell";
import { NitroExpiryNotice } from "@/views/nitroSubscription/ExpiryNotice";
import "./emojiPicker.css";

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
  reaction?: { burst: boolean; toggle(): void };
  placeholder?: string;
  results?: ReactNode;
  onResultsKeyDown?(event: KeyboardEvent<HTMLDivElement>): void;
}

const CATEGORY_ICONS: Record<string, ComponentType<IconProps>> = {
  top: FireIcon,
  recent: ClockIcon,
  favorites: StarIcon,
  people: ReactionIcon,
  nature: NatureIcon,
  food: FoodIcon,
  activity: GameControllerIcon,
  travel: BicycleIcon,
  objects: ObjectIcon,
  symbols: HeartIcon,
  flags: FlagIcon,
};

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
  const premium = (useCurrentUser()?.premium_type ?? 0) > 0;
  const settings = usePickerSettings();
  const top = useTopEmojis(inTabWrapper ? guildId : null);
  const tone = useUserSetting(() => toneIndex(String(setting("textAndImages", "diversitySurrogate") ?? "")));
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
  const sections = useMemo(() => {
    const out: Section[] = [];
    const history = emojiFrecency();
    if (query !== "") {
      const results = searchEmojis(query, [...custom.values(), ...allUnicode()], (k) => (history[k] == null ? null : frecencyScore(history[k])));
      return [{ id: "search", name: t("sMOuuS"), emojis: results.map((e) => withTone(e, tone)) }];
    }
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
      const locked = !relatedEmoji && !typingIndicator && !premium && (guild.id !== guildId || emojis.every((e) => e.type === "custom" && e.animated));
      out.push({ id: `guild-${guild.id}`, name: guild.name, guildId: guild.id, emojis, locked });
    }
    for (const c of UNICODE_CATEGORIES) out.push({ id: c, name: t(CATEGORY_NAMES[c]), emojis: categoryEmojis(c) });
    if (tone !== 0) for (const section of out) {
      if (section.guildId == null) section.emojis = section.emojis.map((e) => withTone(e, tone));
    }
    return out;
  }, [guildId, guilds, premium, custom, settings, favorites, query, tone, top, locale, inTabWrapper, relatedEmoji, typingIndicator, packs]);
  return { sections, favorites, tone };
}

function copyEntries(emoji: PickerEmoji): MenuEntry[] {
  if (!isDeveloperMode()) return [];
  if (emoji.type === "unicode") return [{ type: "item", id: "copy", label: t("ad58UB"), action: () => copyText(emoji.surrogates) }];
  const { id, name, animated } = emoji;
  return [
    { type: "item", id: "devmode-copy-id", label: t("Ap2oVy"), icon: IdIcon,
      action: (event) => copyText(event?.shiftKey ? `<${animated ? "a" : ""}:${name}:${id}>` : id) },
    { type: "item", id: "copy-image-link", label: t("cIoudn"), icon: LinkIcon, action: () => copyText(emojiURL(id, animated, 48)) },
  ];
}

function EmojiMenu({ context, entries, onClose }: { context: EmojiContext; entries: MenuEntry[]; onClose(): void }) {
  const items = useExtensionMenuItems("emoji", context);
  return <ContextMenu onClose={onClose} aria-label={t("XoasSC")} items={items.length ? [...entries, { type: "separator" }, ...items] : entries} />;
}

export function EmojiCell({ id, emoji, locked, favorite, inspected, onSelect, onInspect, onFavorite, hint, attributes }: {
  id: string;
  emoji: PickerEmoji;
  locked: boolean;
  favorite: boolean;
  inspected: boolean;
  onSelect(event: MouseEvent): void;
  onInspect(): void;
  onFavorite(): void;
  hint?: boolean;
  attributes?: HTMLAttributes<HTMLElement>;
}) {
  const src = emoji.type === "custom" ? emojiURL(emoji.id, emoji.animated, 48) : emojiImageURL(emoji.surrogates);
  const guild = emoji.type === "custom" ? getGuild(emoji.guildId) : undefined;
  const names = guild ? t("nXv4/B", { names: emojiName(emoji), guildName: guild.name }) : emojiName(emoji);
  const cell = (
    <button
      type="button"
      id={id}
      tabIndex={-1}
      className={cx("emojiItem", inspected && "emojiItemSelected")}
      aria-label={favorite ? t("9FI9Z0", { names }) : names}
      aria-disabled={locked}
      onMouseMove={onInspect}
      onFocus={onInspect}
      onClick={onSelect}
      onContextMenu={(event) => openContextMenu(event, (close) => {
        const action: MenuEntry = {
          type: "item", id: "favorite", label: t(favorite ? "Ay49KA" : "nNsr67"),
          icon: favorite ? StarIcon : StarOutlineIcon, disabled: locked && !favorite, action: onFavorite,
        };
        const entries = [action, ...copyEntries(emoji)];
        if (emoji.type === "custom") {
          const source = getGuild(emoji.guildId)?.emojis.find((e) => e.id === emoji.id);
          if (source) return <EmojiMenu context={{ emoji: source, guildId: emoji.guildId }} entries={entries} onClose={close} />;
          return <ContextMenu onClose={close} aria-label={t("XoasSC")} items={entries} />;
        }
        return <EmojiMenu context={{ emoji: { id: null, name: emoji.surrogates } }} entries={entries} onClose={close} />;
      })}
    >
      <WindowImage className={cx("emojiSpriteImage", locked && "lockedEmoji")} src={src} alt={emojiName(emoji)} loading="lazy" draggable={false} />
      {locked && (
        <div className="emojiLockIconContainer" style={{ width: 16, height: 16 }}>
          <LockIcon size="custom" width={12} height={12} color="currentColor" className="emojiLockIcon" />
        </div>
      )}
    </button>
  );
  return <li {...attributes} role="gridcell" aria-selected={inspected}>
    {hint ? <Tooltip text={t("glqNsf", { key: "Opt" })} delay={200}>{cell}</Tooltip> : cell}
  </li>;
}

const TONE_NAMES: MessageKey[] = ["bGN1ow", "BVK5b/", "xJWOK8", "MB+T5g", "MODud2", "0uzqsc"];

function DiversitySelector({ tone, onChange }: { tone: number; onChange(tone: number): void }) {
  const [open, setOpen] = useState(false);
  const hand = (i: number) => emojiImageURL(`\u{1F44F}${DIVERSITY_SURROGATES[i]}`);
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
        <WindowImage className="diversityEmojiItemImage" src={hand(tone)} alt="" />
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
              <WindowImage className="diversityEmojiItemImage" src={hand(i)} alt="" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CategoryRail({ sections, active, onJump, onBrowse, discovery }: {
  sections: Section[]; active: number; onJump(index: number): void; onBrowse?: () => void; discovery: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const first = sections.findIndex((s) => s.guildId == null && s.packId == null && UNICODE_CATEGORIES.some((id) => id === s.id));
  const [shortcut, setShortcut] = useState(first >= 7);
  useLayoutEffect(() => setShortcut(first >= 7), [first]);
  const target = () => list.current?.querySelector<HTMLElement>(`[data-category="${first}"]`);
  function onScroll() {
    const node = target(), box = list.current;
    if (node && box) setShortcut(first >= 7 && node.offsetTop - box.offsetTop > box.scrollTop + box.clientHeight - 32);
  }
  return (
    <div className="categoryListWrapper">
      <div ref={list} className="categoryListScroller scroller-base scroller-none" onScroll={onScroll}>
        {onBrowse && <Tooltip text={t("3D0GLv")} position="right">
          <button type="button" className="emojiPackBrowseButton categoryItem wc-focus-ring" data-new={discovery}
            aria-label={discovery ? `${t("3D0GLv")}, ${t("y2b7CA")}` : t("3D0GLv")} onClick={onBrowse}>
            <NitroWheelIcon size="md" />
          </button>
        </Tooltip>}
        {sections.map((s, i) => {
          const guild = s.guildId == null ? undefined : getGuild(s.guildId);
          const Icon = CATEGORY_ICONS[s.id];
          const button =
            guild != null ? (
              <div className="categoryItem categoryItemGuildCategory" role="button" tabIndex={-1} aria-label={guild.name} onClick={() => onJump(i)}>
                {guild.icon != null ? <WindowImage className={cx("guildIcon", i === active && "selected")} src={guildIconURL(guild, 64)} alt="" /> : <div className="guildIconAcronym">{guild.name.slice(0, 2)}</div>}
              </div>
            ) : (
              <div className={cx("categoryItem categoryItemDefaultCategory", i === active && "categoryItemDefaultCategorySelected")} role="button" tabIndex={-1} aria-label={s.name} onClick={() => onJump(i)}>
                {snowflake(s.packIcon) ? <WindowImage src={emojiURL(s.packIcon, false, 24)} alt="" width={24} height={24} /> :
                  Icon != null && <Icon size="custom" width={24} height={24} color="currentColor" className="categoryIcon" />}
              </div>
            );
          const next = sections[i + 1];
          return (
            <div key={s.id} data-category={i}>
              {guild != null ? <Tooltip text={guild.name} position="right">{button}</Tooltip> : button}
              {(guild == null && next?.guildId != null) || (guild != null && next?.guildId == null) ? <hr className="guildCategorySeparator" /> : null}
            </div>
          );
        })}
      </div>
      {first >= 7 && <button type="button" className={cx("unicodeShortcut", !shortcut && "hidden")} aria-hidden={!shortcut} tabIndex={shortcut ? 0 : -1}
        aria-label={t("dT0ctw")} onClick={() => {
          onJump(first);
          target()?.scrollIntoView({ block: "start" });
        }}><ReactionIcon size="custom" width={24} height={24} /></button>}
    </div>
  );
}

function AddEmojiButton({ guildId, close }: { guildId: string | null | undefined; close(): void }) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <Button variant="secondary" size="small" onClick={() => input.current?.click()}>{t("iMJO37")}</Button>
    <input ref={input} hidden type="file" accept={EMOJI_MIME_TYPES.join(",")} onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (!file) return;
      close();
      openEmojiStudio(file, guildId).catch(() => showToast(t("+ITMYX"), { kind: "error" }));
    }} />
  </>;
}

function useResultAnnouncement(query: string, found: boolean) {
  const shown = useRef(false);
  useEffect(() => {
    if (!shown.current) { shown.current = true; return; }
    const timer = setTimeout(() => announce(t(found ? "uZ4F2O" : "IxxiKF"), "polite"), 200);
    return () => clearTimeout(timer);
  }, [query, found]);
}

export function Inspector({ emoji, favorite, rank }: { emoji: PickerEmoji | null; favorite: boolean; rank?: "popular" | "added" }) {
  if (emoji == null) return <div className="inspector" />;
  const src = emoji.type === "custom" ? emojiURL(emoji.id, emoji.animated, 48) : emojiImageURL(emoji.surrogates);
  const guild = emoji.type === "custom" ? getGuild(emoji.guildId) : undefined;
  const pack = emoji.type === "custom" && emoji.packId ? useEmojiPacks.getState().byEmoji.get(emoji.id) : undefined;
  return (
    <div className="inspector">
      <div className="graphicPrimary" aria-hidden>
        <WindowImage src={src} alt="" className="inspectorEmoji" />
      </div>
      <div className="textWrapper">
        <div className="titlePrimary body-md/semibold">
          {favorite && <StarIcon size="custom" width={15} height={15} className="inspectorFavorite" color="currentColor" aria-label={t("+fdUkf", { names: `:${emojiName(emoji)}:` })} />}
          :{emojiName(emoji)}:
        </div>
        {guild != null && <div className="titleSecondary body-xs/normal">{tx("KFW2aY", { guildName: guild.name })}</div>}
        {pack && <div className="titleSecondary body-xs/normal">{tx("VEfeux", { packName: <>
          <NitroWheelIcon aria-label={t("leUgZw")} size="custom" width={10} height={10} /> {pack.name}</> })}</div>}
      </div>
      {rank ? <div className="inspectorBadge" data-rank={rank}>
        {rank === "popular" ? <FireIcon size="xs" color="currentColor" /> : <SparklesIcon size="xs" color="currentColor" />}
        <Text tag="span" variant="body-sm/semibold" color="text-overlay-light">{t(rank === "popular" ? "TR2B4T" : "1aZ4V6")}</Text>
      </div> : guild?.icon != null && <WindowImage className="graphicSecondary" src={guildIconURL(guild, 32)} alt="" aria-hidden />}
    </div>
  );
}

function toggled(previous: Set<string>, id: string) {
  const next = new Set(previous);
  if (!next.delete(id)) next.add(id);
  return next;
}

const EXPANDED_KEY = "EmojiStore.expandedSectionsByGuildIds";

function emojiAt(row: Row, index: number) {
  return row.toggle && index === row.start + row.count - 1 ? null : row.section.emojis[index];
}

function useEmojiGrid(sections: Section[], bannerHeight: number) {
  const [collapsed, setCollapsed] = useState(() => new Set<string>());
  const [expanded, setExpanded] = useState(() => new Set(readJSON<string[]>(EXPANDED_KEY, [])));
  const [position, setPosition] = useState<Position | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(360);
  const [columns, setColumns] = useState(9);
  const scroller = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const gridId = useId();
  const cell = useContext(PickerCellSize);
  useEffect(() => {
    if (isPhone()) return;
    const frame = requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el == null) return;
    const ro = new ResizeObserver(([entry]) => {
      setHeight(el.clientHeight);
      setColumns(Math.max(1, Math.floor(entry.contentRect.width / cell)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [cell]);
  const rows = useMemo(() => layout(sections, columns, collapsed, expanded, bannerHeight, cell),
    [sections, columns, collapsed, expanded, bannerHeight, cell]);
  const active = rows.findLast((r) => r.count === 0 && r.top <= scrollTop + 1)?.section ?? sections[0];
  const row = rows[rowAt(rows, position)];
  const inspected = row && position ? emojiAt(row, position.index) : null;
  const last = rows.at(-1);
  const total = last == null ? 0 : last.top + last.height + 8;
  const visible = rows.filter((r) => r.top + r.height > scrollTop - 200 && r.top < scrollTop + height + 200);
  const selectedId = position && visible.includes(row) ? `${gridId}-${position.sectionId}-${position.index}` : undefined;
  useLayoutEffect(() => {
    const input = search.current;
    if (input == null) return;
    input.setAttribute("aria-controls", gridId);
    if (selectedId) input.setAttribute("aria-activedescendant", selectedId);
    else input.removeAttribute("aria-activedescendant");
  }, [gridId, selectedId]);

  function scroll(top: number) {
    if (scroller.current == null) return;
    scroller.current.scrollTop = top;
    setScrollTop(scroller.current.scrollTop);
  }

  function jump(id: string) {
    setPosition({ sectionId: id, index: 0 });
    if (collapsed.has(id)) setCollapsed(toggled(collapsed, id));
    scroll(rows.find((r) => r.section.id === id)?.top ?? 0);
    if (!isPhone()) search.current?.focus();
  }

  function toggleRows(id: string) {
    const next = toggled(expanded, id);
    setExpanded(next);
    writeJSON(EXPANDED_KEY, [...next]);
    if (!next.has(id)) jump(id);
    setPosition({ sectionId: id, index: columns * 3 - 1 });
  }

  function navigate(key: string, ctrl: boolean) {
    const next = move(rows, position, key, ctrl);
    if (next == null) return;
    setPosition(next);
    const target = rows[rowAt(rows, next)];
    if (target.top < scrollTop + HEADER) scroll(target.top - HEADER);
    else if (target.top + target.height > scrollTop + height) scroll(target.top + target.height - height);
    search.current?.focus({ preventScroll: true });
  }

  return { gridId, search, scroller, position, setPosition, collapsed, setCollapsed, expanded, scroll, setScrollTop, active, row, inspected, visible, total, jump, toggleRows, navigate };
}

interface EmojiRowsProps {
  banner?: React.ReactNode;
  removePack(id: string): void;
  grid: {
    gridId: string;
    scroller: RefObject<HTMLDivElement | null>;
    position: Position | null;
    setPosition(position: Position | null): void;
    collapsed: Set<string>;
    setCollapsed(next: Set<string>): void;
    expanded: Set<string>;
    active: Section;
    row?: Row;
    visible: Row[];
    total: number;
    setScrollTop(top: number): void;
  };
  locked(emoji: PickerEmoji): boolean;
  favorites: Set<string>;
  unseen(id: string): boolean;
  activate(row: Row, index: number, alt: boolean, shift: boolean): void;
}

const favoriteHint = "hotspot:FAVORITE_EMOJI_TOOLTIP";

function NewEmojiFrame({ row, unseen }: { row: Row; unseen(id: string): boolean }) {
  const { emojis, added = 0 } = row.section;
  const fresh = emojis.slice(row.start, row.start + row.count).map((emoji, index) =>
    row.start + index >= emojis.length - added && emoji.type === "custom" && unseen(emoji.id));
  const first = fresh.indexOf(true), count = fresh.filter(Boolean).length;
  if (!count) return null;
  return <div className="newEmojiFrame" aria-hidden style={{ top: row.top, height: row.height, insetInlineStart: first * row.height, width: count * row.height }}>
    <div className="newEmojiBadge" style={{ width: row.height }}>
      <SparklesIcon size="custom" width={12} height={12} color="currentColor" />
      <Text tag="span" variant="body-xs/semibold" color="text-overlay-light">{t("y2b7CA")}</Text>
    </div>
  </div>;
}

function EmojiRows({ grid, locked, favorites, unseen, activate, banner, removePack }: EmojiRowsProps) {
  const { gridId, scroller, position, setPosition, collapsed, setCollapsed, expanded, row, visible, total, setScrollTop } = grid;
  const [hint, setHint] = useState(() => !readJSON(favoriteHint, false));
  const decorated = useHasHook("emoji.cell");
  useHookRevision();
  useEffect(() => () => writeJSON(favoriteHint, true), []);
  function renderRow(r: Row) {
    const section = r.section;
    const id = section.id;
    if (r.count === 0) {
      const open = !collapsed.has(id);
      const packId = section.packId;
      return (
        <div key={id} className="sectionHeader" style={{ top: r.top }}>
          {id === "search" ? <span className="headerLabel body-sm/semibold">{section.name}</span> : (
            <button type="button" className="sectionHeaderButton interactive" aria-expanded={open} onClick={() => {
              setCollapsed(toggled(collapsed, id));
              if (position?.sectionId === id) setPosition(null);
            }}>
              {packId && <NitroWheelIcon size="xs" className="emojiPackWheel" />}
              <span className="headerLabel body-sm/semibold">{section.name}</span>
              <ChevronSmallDownIcon size="custom" width={16} height={16} color="currentColor" className={cx("headerCollapseIcon", !open && "headerCollapseIconCollapsed")} />
            </button>
          )}
          {packId && <button className="emojiPackRemove body-sm/medium" type="button" aria-label={`${t("2zxYCx")} ${section.name}`}
            onClick={() => removePack(packId)}>{t("2zxYCx")}</button>}
        </div>
      );
    }
    return (
      <ul key={`${id}-${r.start}`} className="emojiListRow" role="row" style={{ top: r.top, height: r.height, gridAutoColumns: r.height }}>
        {Array.from({ length: r.count }, (_, column) => {
          const index = r.start + column;
          const emoji = emojiAt(r, index);
          const selected = row === r && position?.index === index;
          const inspect = () => { if (!selected) setPosition({ sectionId: id, index }); };
          const select = (event: MouseEvent) => { setHint(false); activate(r, index, event.altKey, event.shiftKey); };
          const cellId = `${gridId}-${id}-${index}`;
          if (emoji == null) {
            const open = expanded.has(id);
            const Icon = open ? ChevronSmallUpIcon : ChevronSmallDownIcon;
            return (
              <li key="toggle" role="gridcell" aria-selected={selected}>
                <button type="button" id={cellId} className={cx("emojiItem serverToggle", selected && "emojiItemSelected")} aria-label={t(open ? "/K2RDH" : "NZI2Zk")} aria-expanded={open} onMouseMove={inspect} onFocus={inspect} onClick={select}>
                  <Icon size="md" />
                </button>
              </li>
            );
          }
          return <EmojiCell key={index} attributes={decorated ? applyHooks("emoji.cell", {}, { emoji, id: favoriteKey(emoji), section: id }) : undefined} id={cellId} emoji={emoji} locked={locked(emoji)} favorite={favorites.has(favoriteKey(emoji))} inspected={selected} onInspect={inspect} onSelect={select} onFavorite={() => activate(r, index, true, false)} hint={hint} />;
        })}
      </ul>
    );
  }
  return (
    <div id={gridId} ref={scroller} className="emojiList scroller-base scroller-thin" role="grid" aria-label={t("Xu3wE3")} onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}>
      <div style={{ height: total, position: "relative" }}>
        {banner}
        {visible.map(renderRow)}
        {visible.map((r) => r.count > 0 && r.section.added ? <NewEmojiFrame key={`new-${r.start}`} row={r} unseen={unseen} /> : null)}
        {grid.active.id === "search" && grid.active.emojis.length === 0 && <div className="noSearchResults body-md/medium">{t("FVJt+8")}</div>}
      </div>
    </div>
  );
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
    <ExpressionUpsell title={t("0+11FF")} text={t("dURIzS")} close={onClose} buy={() => viewNitro(onLeave)} />;
}

function FavoriteTip() {
  const favorites = usePickerSettings().favoriteEmojis?.emojis;
  const shown = useDiscoveryContent(DiscoveryContent.EMOJI_PICKER_FAVORITE_EMOJIS_TIP, !favorites?.length);
  if (!shown) return null;
  return <div className="emojiFavoriteTip">
    <HeartIcon size="custom" width={16} height={16} className="emojiFavoriteTip-heart" />
    <Text variant="body-xs/normal" className="emojiFavoriteTip-text">{t("xdRf69")}</Text>
    <Clickable className="emojiFavoriteTip-close" aria-label={t("WAI6xu")} onClick={() => void dismissDiscoveryContent(DiscoveryContent.EMOJI_PICKER_FAVORITE_EMOJIS_TIP)
      .catch(() => showToast(t("F8FvUy"), { kind: "error" }))}><XSmallIcon size="custom" width={14} height={14} color="currentColor" /></Clickable>
  </div>;
}

type GridProps = EmojiPickerProps & { packs?: readonly EmojiPack[]; onBrowse(): void };

export function EmojiPicker(props: EmojiPickerProps) {
  const { inTabWrapper, relatedEmoji, unicodeOnly, gift, initialPackId } = props;
  const catalog = usePickerPacks(!relatedEmoji && !unicodeOnly && !gift);
  const [target, setTarget] = useState(initialPackId);
  const show = !!catalog && target !== undefined;
  const back = () => setTarget(undefined);
  return <div className={cx("emojiPickerWrapper", inTabWrapper && "emojiPickerHasTabWrapper", props.reaction?.burst && "isBurstReactionPicker")}>
    <NitroExpiryNotice onClose={props.onClose} />
    <FavoriteTip />
    {show ? <div className="emojiPicker">
      <PackPane catalog={catalog} targetId={target ?? undefined} back={back} picker={props} />
    </div> : <PickerGrid {...props} packs={catalog?.packs} onBrowse={() => setTarget(null)} />}
  </div>;
}

function PackPane({ catalog, targetId, back, picker }: {
  catalog: NonNullable<ReturnType<typeof usePickerPacks>>; targetId?: string; back(): void; picker: EmojiPickerProps;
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
  return <EmojiPackBrowser packs={catalog.packs} targetId={targetId} favorites={favorites} onBack={back}
    pinned={settings.pinnedEmojiPacks?.packIds ?? []} onPin={pinEmojiPack} onSelect={select} onNitro={() => viewNitro(picker.onClose)} />;
}

function useUnlockedSections(sections: Section[], { message, guildId, channelId }: EmojiPickerProps): Section[] {
  const unlocking = useHasHook("emoji.locked") && message;
  const revision = useHookRevision();
  return useMemo(() => unlocking ? sections.map((section) => section.locked && !section.emojis.some((emoji) => pickerLocked(emoji, { message, guildId, channelId }))
    ? { ...section, locked: false } : section) : sections, [sections, unlocking, message, guildId, channelId, revision]);
}

function PickerGrid(props: GridProps) {
  const { guildId, onClose, inTabWrapper = false, relatedEmoji = false, unicodeOnly = false, typingIndicator = false, packs, results } = props;
  const [query, setQuery] = usePickerQuery();
  const discovery = usePackDiscovery(!!packs && !query);
  const { sections: found, favorites, tone } = useSections(guildId, inTabWrapper, results ? "" : query, relatedEmoji, unicodeOnly, typingIndicator, packs);
  const sections = useUnlockedSections(found, props);
  const locked = (emoji: PickerEmoji) => !relatedEmoji && !typingIndicator && pickerLocked(emoji, props);
  const [offer, setOffer] = useState<PickerOffer>();
  const offers = { role: (guildId: string) => setOffer({ guildId }), nitro: () => setOffer({}) };
  const grid = useEmojiGrid(sections, discovery ? packBannerHeight : 0);
  const { search, position, setPosition, row, active, scroll, jump, inspected } = grid;
  const premium = (useCurrentUser()?.premium_type ?? 0) > 0;
  const custom = !relatedEmoji && !unicodeOnly && !typingIndicator && !props.gift;
  const lockedOnly = custom && !premium && !query && grid.visible.length > 0 && grid.visible.every((r) => r.section.locked);
  useResultAnnouncement(query, sections.some((s) => s.emojis.length > 0));
  const favorite = inspected != null && favorites.has(favoriteKey(inspected));
  const { rank, unseen } = useTopRow(guildId, sections, position);
  function browse() {
    if (discovery) dismissPackDiscovery();
    props.onBrowse();
  }
  function focusSearch() { if (!isPhone()) search.current?.focus({ preventScroll: true }); }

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
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
    if (event.key === "Escape") return offer ? setOffer(undefined) : onClose();
    if (offer) return;
    const inSearch = event.target === search.current;
    if (!inSearch && !(event.target instanceof Element && event.target.closest(".emojiItem"))) return;
    if (event.key === "Enter" || (!inSearch && event.key === " ")) {
      event.preventDefault();
      event.stopPropagation();
      if (row && position && !event.repeat) activate(row, position.index, event.altKey, event.shiftKey);
      return;
    }
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    if (inSearch && query && !event.ctrlKey && (event.key === "Home" || event.key === "End")) return;
    event.preventDefault();
    event.stopPropagation();
    grid.navigate(event.key, event.ctrlKey || event.metaKey);
  }

  return (
      <div className="emojiPicker" id={inTabWrapper && !relatedEmoji ? "emoji-picker-tab-panel" : undefined} role="tabpanel" onKeyDown={results ? props.onResultsKeyDown : onKeyDown}>
        <div className="emojiPickerHeader">
          <SearchBar query={query} inputRef={search} onChange={(value) => {
            setQuery(value);
            setPosition(value ? { sectionId: "search", index: 0 } : null);
            scroll(0);
          }} placeholder={props.placeholder ?? t(props.reaction ? props.reaction.burst ? "h7ES+n" : "6any2A" : "KgK5qg")} size="md" autoFocus={!isPhone()} aria-label={t("tCauZX")} />
          {props.reaction && <SuperReactionToggle burst={props.reaction.burst} onClose={onClose}
            toggle={() => { props.reaction?.toggle(); focusSearch(); }} />}
          <DiversitySelector tone={tone} onChange={(i) => updateUserSettings({ textAndImages: { diversitySurrogate: DIVERSITY_SURROGATES[i] } }).catch((err: unknown) => console.error("[emoji] tone update failed", err))} />
          {custom && (!props.channelId || guildId) && <AddEmojiButton guildId={guildId} close={onClose} />}
        </div>
        {query === "" && <CategoryRail sections={sections} active={sections.indexOf(active)} onJump={(i) => jump(sections[i].id)}
          discovery={discovery} onBrowse={packs ? browse : undefined} />}
        {results ?? <div className="bodyWrapper">
          <div className="emojiPickerListWrapper">
            {query && !grid.visible.some((r) => r.count > 0) && <Text className="emojiNoResults" variant="body-md/normal" color="text-muted">{t("IxxiKF")}</Text>}
            <EmojiRows grid={grid} locked={locked} favorites={favorites} unseen={unseen} activate={activate}
              removePack={(id) => { focusSearch(); pinEmojiPack(id, false); }}
              banner={discovery && <PackDiscoveryBanner onView={browse} onDismiss={() => { focusSearch(); dismissPackDiscovery(); }} />} />
            {custom && !premium && <NitroPill text="gMVjeS" visible={lockedOnly} onOpen={() => viewNitro(onClose)} />}
          </div>
        </div>}
        {!results && <Inspector emoji={inspected} favorite={favorite} rank={rank} />}
        {offer && <LockedEmojiOffer offer={offer} onClose={() => { setOffer(undefined); focusSearch(); }} onLeave={onClose} />}
      </div>
  );
}
