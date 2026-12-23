import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, cx, SearchBar, Spinner, Tooltip, useEscapeLayer } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Sticker, StickerItem } from "@/discord/types";
import { t, tx } from "@/i18n";
import { isPhone } from "@/platform/phone";
import { ChevronSmallDownIcon, ChevronSmallRightIcon, ClockIcon, LockIcon, NitroWheelIcon, PlusMediumIcon, StarIcon, StickerIcon } from "@/icons";
import { ExpressionUpsell } from "./ExpressionUpsell";
import { getGuildStickerAccess } from "@/stores/actions/guildStickers";
import { getGuild } from "@/stores/guild";
import { stickerAvailability, stickerText } from "@/stores/stickerAccess";
import { animateStickers, useUserSetting } from "@/stores/userSettings";
import { guildIconURL } from "@/utils/cdn";
import { guildAcronym } from "@/views/guilds/ordering";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { openGuildSettings } from "@/views/guilds/settings";
import { StickerDialog, useStickerAccess } from "@/views/guilds/settings/StickerDialog";
import { openModal } from "@/views/menus/shared";
import { openStickerMenu } from "@/views/menus/StickerContextMenu";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { useProto } from "@/views/settings/prefs";
import { NitroPill } from "./NitroPill";
import { navigatePicker } from "./pickerNavigation";
import { usePickerQuery } from "./PickerSearch";
import { toggleFavoriteSticker, usePickerSettings } from "./pickerSettings";
import { StickerImage } from "./StickerImage";
import { useStickerPicker, type StickerSection } from "./stickers";
import "./stickerPicker.css";

interface Props {
  guildId?: string | null;
  channelId: string;
  initialPackId?: string | null;
  asText?: boolean;
  onClose(): void;
  onSelect(sticker: StickerItem): void;
  placeholder?: string;
  results?: ReactNode;
  onResultsKeyDown?(event: KeyboardEvent<HTMLDivElement>): void;
}

const empty: string[] = [];
const collapsedPath = ["textAndImages", "stickerPickerCollapsedSections"];
const suggestions = ["laugh", "wave", "yes", "dance", "sad", "no", "hi", "bye", "cry", "ok"];

function SectionIcon({ section, size, play = false }: { section: StickerSection; size: number; play?: boolean }) {
  const { kind, id } = section;
  if (kind === "pack") {
    const cover = section.stickers.find((s) => s.id === section.cover_sticker_id) ?? section.stickers[0];
    return <StickerImage size={size} sticker={cover} play={play} />;
  }
  if (kind === "guild") {
    const guild = getGuild(id);
    if (!guild) return null;
    return guild.icon ? <img src={guildIconURL(guild, 64, play)} alt="" width={size} height={size} /> :
      <span className="stickerGuildInitials" aria-hidden style={{ width: size, height: size }}>{guildAcronym(guild.name)}</span>;
  }
  const Icon = kind === "favorite" ? StarIcon : kind === "recent" ? ClockIcon : NitroWheelIcon;
  return <Icon size={size > 16 ? "md" : "xs"} />;
}

interface RailProps {
  sections: StickerSection[];
  selected?: string;
  jump(id: string): void;
  play: boolean;
}

function CategoryRail({ sections, selected, jump, play }: RailProps) {
  const [hover, setHover] = useState("");
  const rail = useRef<HTMLDivElement>(null);
  const first = sections.findIndex((section) => section.kind === "pack");
  const [shortcut, setShortcut] = useState(first >= 7);
  useLayoutEffect(() => setShortcut(first >= 7), [first]);
  const target = () => rail.current?.querySelectorAll<HTMLElement>(".stickerCategory")[first];
  return <div className="stickerRailWrapper"><div ref={rail} className="stickerRail scroller-base scroller-none" onMouseLeave={() => setHover("")} onScroll={() => {
    const node = target(), box = rail.current;
    if (node && box) setShortcut(first >= 7 && node.offsetTop - box.offsetTop > box.scrollTop + box.clientHeight - 32);
  }}>
    {sections.map((section, index) => <Tooltip key={section.id} text={section.name} position="left">
      <button type="button" className="stickerCategory" data-separator={index > 0 && section.kind === "pack" && sections[index - 1].kind !== "pack"}
        aria-pressed={section.id === selected} aria-label={section.kind === "recent" ? t("RxAmVC") : section.name} onMouseEnter={() => setHover(section.id)}
        onClick={() => jump(section.id)}>
        <SectionIcon section={section} size={32} play={play && hover === section.id} />
      </button>
    </Tooltip>)}
  </div>
    {first >= 7 && <button type="button" className={cx("unicodeShortcut", !shortcut && "hidden")} aria-hidden={!shortcut} tabIndex={shortcut ? 0 : -1}
      aria-label={t("eMPWlT")} onClick={() => { jump(sections[first].id); target()?.scrollIntoView({ block: "start" }); }}><StickerIcon size="md" /></button>}
  </div>;
}

export function StickerInspector({ sticker, source }: { sticker?: Sticker; source?: StickerSection }) {
  return <div className="stickerInspector" aria-live="polite">
    {sticker && source && <>
      <div className="stickerSample">
        <StickerImage sticker={sticker} size={32} play={false} />
        <span><SectionIcon section={source} size={16} /></span>
      </div>
      <div><strong>{sticker.name}</strong>
        <div>{tx("cZOkbs", { source: source.name, $b: (text, key) => <strong key={key}>{text}</strong> })}</div>
      </div>
    </>}
  </div>;
}

function EmptySearch({ select }: { select(value: string): void }) {
  return <div className="stickerEmptySearch"><span>{t("zc+LQd")}</span>
    <div>{suggestions.map((word) => <button key={word} type="button" onClick={() => select(word)}>{word}</button>)}</div>
  </div>;
}

function GuildPrompt({ id, close }: { id: string; close(): void }) {
  const boost = getGuildStickerAccess(id)?.capacity === 0;
  if (boost) return <div className="stickerPrompt">
    <span>{t("AXWla1", { count: 15 })}</span>
    <Button size="small" onClick={() => { close(); openBoostPerks(id); }}>{t("Gb+BJD")}</Button>
  </div>;
  return <div className="stickerPrompt">
    <span>{t("S83wgh")}</span>
    <Button size="small" onClick={() => {
      if (!getGuildStickerAccess(id)) return;
      close();
      openGuildSettings(id, "stickers");
    }}>{t("bwNjug")}</Button>
  </div>;
}

export function chooseSticker(channelId: string, sticker: Sticker, favorite: boolean, actions: Pick<Props, "onSelect" | "onClose" | "asText"> & { onLocked(): void }) {
  const status = actions.asText && stickerText(channelId, sticker) !== undefined ? "ready" : stickerAvailability(channelId, sticker);
  if (status === "nitro") actions.onLocked();
  if (status !== "ready") return;
  if (favorite) return toggleFavoriteSticker(sticker.id);
  actions.onSelect(sticker);
  actions.onClose();
}

export function stickerLabel({ name, description }: Sticker, locked: boolean) {
  const label = t("rk6pOw", { stickerName: description ? `${name}, ${description}` : name });
  return locked ? `${label}, ${t("q1D42l")}` : label;
}

type Inspected = { id: string; section: string };
interface GridProps {
  section: StickerSection;
  folded: boolean;
  toggle(): void;
  create?: () => void;
  inspect(at: Inspected): void;
  at?: Inspected;
  play: boolean;
  choose(sticker: Sticker, favorite: boolean): void;
  locked(sticker: Sticker): boolean;
  close(): void;
}

function StickerSectionGrid({ section, folded, toggle, create, inspect, at, play, choose, locked, close }: GridProps) {
  const { id, name, kind, stickers } = section;
  const Chevron = folded ? ChevronSmallRightIcon : ChevronSmallDownIcon;
  const heading = kind !== "search" || section.locked;
  return <section className="stickerSection" data-sticker-section={id} data-nitro={section.locked} aria-label={name}>
    {heading && <button className="stickerSectionHeader" type="button" aria-label={t("7lLCjZ", { categoryName: name })}
      aria-expanded={!folded} onClick={toggle}>
      <SectionIcon section={section} size={16} /><span>{name}</span><Chevron size="xs" />
    </button>}
    {!folded && (stickers.length ? <div className="stickerGrid">
      {stickers.map((sticker) => {
        const inspected = at?.id === sticker.id && at.section === id;
        const lock = !section.locked && locked(sticker);
        const focus = () => inspect({ section: id, id: sticker.id });
        return <button type="button" className="stickerItem" key={sticker.id} data-sticker-id={sticker.id}
          data-inspected={inspected} aria-label={stickerLabel(sticker, lock || !!section.locked)}
          onMouseEnter={focus} onFocus={focus} onClick={(event) => choose(sticker, event.altKey)}
          onContextMenu={(event) => openStickerMenu(event, sticker)}>
          <StickerImage sticker={sticker} size={96} play={play && inspected} />
          {lock && <span className="stickerItemLock"><LockIcon size="xs" /></span>}
        </button>;
      })}
      {create && <button type="button" className="stickerItem stickerCreate" aria-label={t("UwF+Cw")} onClick={create}>
        <span><PlusMediumIcon size="sm" /></span>{t("+nEuqr")}
      </button>}
    </div> : <GuildPrompt id={id} close={close} />)}
  </section>;
}

function useNavigation(initialPackId: string | null | undefined, sections: StickerSection[], query: string) {
  const list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState("");
  const [lockedOnly, setLockedOnly] = useState(false);
  const [collapsed, setCollapsed] = useProto(collapsedPath, empty);
  const initial = useRef(initialPackId);
  const [jumpTo, jump] = useState<string>();
  const update = (id: string, fold: boolean) => setCollapsed(fold ? [...collapsed, id] : collapsed.filter((key) => key !== id));
  useLayoutEffect(() => {
    const id = jumpTo ?? initial.current;
    if (!id || query || !list.current) return;
    const node = Array.from(list.current.querySelectorAll<HTMLElement>("[data-sticker-section]"))
      .find((el) => el.dataset.stickerSection === id);
    if (!node) return;
    initial.current = null;
    if (collapsed.includes(id)) update(id, false);
    node.scrollIntoView({ block: "start" });
    setActive(id);
    jump(undefined);
  }, [sections, query, jumpTo, collapsed]);
  function scroll() {
    const el = list.current;
    if (!el || query) return;
    const box = el.getBoundingClientRect();
    const visible = Array.from(el.querySelectorAll<HTMLElement>("[data-sticker-section]")).filter((node) => {
      const { top, bottom } = node.getBoundingClientRect();
      return bottom > box.top && top < box.bottom;
    });
    setLockedOnly(visible.length > 0 && visible.every((node) => node.dataset.nitro === "true"));
    if (el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1) return setActive(sections.at(-1)?.id ?? "");
    const edge = el.getBoundingClientRect().top + 20;
    for (const section of el.querySelectorAll<HTMLElement>("[data-sticker-section]")) {
      if (section.getBoundingClientRect().bottom > edge) return setActive(section.dataset.stickerSection ?? "");
    }
  }
  const selected = sections.some((s) => s.id === active) ? active : sections[0]?.id;
  return { list, scroll, lockedOnly, jump, selected, collapsed, update };
}

export function StickerPicker({ channelId, guildId, initialPackId, asText, onSelect, onClose, placeholder, results, onResultsKeyDown }: Props) {
  const [term, setTerm] = usePickerQuery();
  const [at, inspect] = useState<Inspected>();
  const [upsell, showUpsell] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const query = results ? "" : term.trim();
  const { guild, access } = useStickerAccess(guildId);
  const { favoriteStickers, stickerFrecency } = usePickerSettings();
  const catalog = useStickerPicker(channelId, query, favoriteStickers?.stickerIds ?? empty,
    stickerFrecency?.stickers, access?.stickers.length === 0 ? guild?.id : undefined, asText);
  const { sections, index, failed, loading, retry } = catalog;
  const nav = useNavigation(initialPackId, sections, query);
  const reduced = useReducedMotion();
  const play = useUserSetting(animateStickers) !== "never" && !reduced;
  const item = at && index.get(at.id);
  function change(next: string) {
    setTerm(next);
    inspect(undefined);
    search.current?.focus();
  }
  const dismiss = () => { showUpsell(false); search.current?.focus(); };
  const buy = () => { onClose(); openNitroPurchase(); };
  useEscapeLayer(dismiss, upsell);
  useEscapeLayer(() => change(""), term !== "" && !upsell);
  const choose = (sticker: Sticker, favorite: boolean) =>
    chooseSticker(channelId, sticker, favorite, { asText, onSelect, onClose, onLocked: () => showUpsell(true) });
  const create = guild && access?.canUpload ? () => {
    const current = getGuildStickerAccess(guild.id);
    if (!current?.canUpload || current.accountId !== access.accountId) return;
    onClose();
    openModal((close) => <StickerDialog guildId={guild.id} accountId={current.accountId} close={close} />);
  } : undefined;
  return <div className="stickerPicker" id="sticker-picker-tab-panel" role="tabpanel"
    onKeyDown={results ? onResultsKeyDown : (event) => { if (!upsell) navigatePicker(event, ".stickerItem:enabled"); }}>
    <div className="gifHeader" inert={upsell}>
      <SearchBar inputRef={search} query={term} onChange={change} placeholder={placeholder ?? t(!loading && !failed && !query && !sections.length ? "Pck/4U" : "dt5h1C")} size="md" autoFocus={!isPhone()} />
    </div>
    {results ?? <div className="stickerPickerBody" inert={upsell}>
      {!query && <CategoryRail sections={sections} selected={nav.selected} jump={nav.jump} play={play} />}
      <div key={query} className="stickerList scroller-base scroller-thin" ref={nav.list} onScroll={nav.scroll}>
        {loading && <Spinner type="pulsingEllipsis" aria-label={t("pfChQr")} />}
        {failed && <div role="alert">{t("O1iRT8")}<Button size="small" onClick={retry}>{t("w3ND8L")}</Button></div>}
        {!loading && !failed && sections.length === 0 && (query ? <EmptySearch select={change} /> :
          <div className="stickerEmptySearch"><strong>{t("HEm04J")}</strong><p>{t("FnNud4")}</p><Button icon={NitroWheelIcon} onClick={buy}>{t("8Sh5fg")}</Button></div>)}
        {sections.map((section) => {
          const folded = nav.collapsed.includes(section.id) && section.id !== "SEARCH_RESULTS";
          return <StickerSectionGrid key={section.id} section={section} folded={folded} toggle={() => nav.update(section.id, !folded)}
            at={at} inspect={inspect} play={play} choose={choose} close={onClose} create={section.id === guildId ? create : undefined}
            locked={(sticker) => !!index.get(sticker.id)?.section.locked} />;
        })}
      </div>
      <NitroPill text="eontIh" visible={nav.lockedOnly && !query} onOpen={buy} />
    </div>}
    {!results && <StickerInspector sticker={item?.sticker} source={item?.section} />}
    {upsell && <ExpressionUpsell title={t("Eukdgl")} text={t("sMmd7s")} close={dismiss} buy={buy} />}
  </div>;
}
