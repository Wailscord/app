import { useEffect, useRef, useState, type MouseEvent } from "react";
import { cx, Text, TextButton } from "@/components/common";
import type { Sticker } from "@/discord/types";
import { BoostTier2SimpleIcon, LockIcon, PlusSmallIcon, StickerIcon } from "@/icons";
import { t } from "@/i18n";
import { getGuildStickerAccess } from "@/stores/actions/guildStickers";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { openGuildSettings } from "@/views/guilds/settings";
import { openStickerMenu } from "@/views/menus/StickerContextMenu";
import { ListHeader, NitroDivider, PreviewStack } from "./PickerParts";
import { usePickerSettings } from "./pickerSettings";
import { StickerImage } from "./StickerImage";
import { StickerSectionIcon } from "./StickerRail";
import type { useFoldMotion } from "./sectionMotion";
import type { StickerSection } from "./stickers";

export interface InspectedSticker {
  id: string;
  section: string;
}

export type StickerMotion = "always" | "interaction" | "never";

export const CREATE = "create";
const WIDE = 446;

export function stickerLabel({ name, description }: Sticker, locked: boolean) {
  const label = t("rk6pOw", { stickerName: description ? `${name}, ${description}` : name });
  return locked ? `${label}, ${t("q1D42l")}` : label;
}

export function CreateGlyph({ size }: { size: number }) {
  return <span className="stickerCreateGlyph" style={{ width: size, height: size }}>
    <PlusSmallIcon size="custom" width={size / 2} height={size / 2} color="currentColor" />
  </span>;
}

function GuildPrompt({ id, close }: { id: string; close(): void }) {
  const boost = getGuildStickerAccess(id)?.capacity === 0;
  function open() {
    if (boost) {
      close();
      openBoostPerks(id);
    } else if (getGuildStickerAccess(id)) {
      close();
      openGuildSettings(id, "stickers");
    }
  }
  return <div className="stickerPrompt">
    {boost ? <BoostTier2SimpleIcon size="md" color="currentColor" /> : <StickerIcon size="custom" width={20} height={20} color="currentColor" />}
    <Text variant="body-sm/normal" color="interactive-text-default" className="stickerPromptText">{boost ? t("AXWla1", { count: 15 }) : t("S83wgh")}</Text>
    <TextButton onClick={open}>{t(boost ? "Gb+BJD" : "bwNjug")}</TextButton>
  </div>;
}

interface TileProps {
  sticker: Sticker;
  inspected: boolean;
  lock: boolean;
  hidden: boolean;
  play: boolean;
  onInspect(): void;
  choose(sticker: Sticker, favorite: boolean): void;
}

function StickerTile({ sticker, inspected, lock, hidden, play, onInspect, choose }: TileProps) {
  const favorites = usePickerSettings().favoriteStickers?.stickerIds;
  const [pulse, setPulse] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function select(event: MouseEvent) {
    if (event.altKey && !favorites?.includes(sticker.id)) {
      setPulse(true);
      timer.current = window.setTimeout(() => setPulse(false), 300);
    }
    choose(sticker, event.altKey);
  }
  return <button type="button" className={cx("stickerItem", pulse && "showPulse")} data-sticker-id={sticker.id} data-inspected={inspected} data-locked={lock}
    aria-label={stickerLabel(sticker, lock || hidden)} onMouseMove={inspected ? undefined : onInspect} onFocus={onInspect} onClick={select}
    onContextMenu={(event) => openStickerMenu(event, sticker)}>
    <StickerImage sticker={sticker} size={96} play={play} />
    {lock && <span className="stickerItemLock"><LockIcon size="xs" color="currentColor" /></span>}
  </button>;
}

interface SectionsProps {
  sections: StickerSection[];
  fold: ReturnType<typeof useFoldMotion>;
  selected?: string;
  at?: InspectedSticker;
  animate: StickerMotion;
  guildId?: string | null;
  inspect(at: InspectedSticker): void;
  choose(sticker: Sticker, favorite: boolean): void;
  locked(sticker: Sticker): boolean;
  create?(): void;
  close(): void;
}

export function firstSticker(sections: StickerSection[], collapsed: string[]): InspectedSticker | undefined {
  const section = sections.find(({ id, stickers }) => stickers.length > 0 && !collapsed.includes(id));
  return section && { id: section.stickers[0].id, section: section.id };
}

export function StickerSections(props: SectionsProps) {
  const { sections, fold, selected, at, animate, guildId, inspect, choose, locked, create, close } = props;
  const grid = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const node = grid.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width - 8 > WIDE));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return <div ref={grid}>{sections.map((section, index) => {
    const { id, name, stickers } = section;
    const phase = fold.phase(id);
    const folded = !fold.isOpen(id) && id !== "SEARCH_RESULTS";
    const next = sections[index + 1]?.locked;
    const heading = section.kind !== "search" || section.locked;
    return <section key={id} className={cx("stickerSection", section.locked && "pickerLocked")} data-sticker-section={id} data-fold={id} data-phase={phase} data-nitro={section.locked} aria-label={name}>
      {heading && <ListHeader name={name} icon={<StickerSectionIcon section={section} size={section.kind === "pack" ? 12 : 16} />} open={!folded} phase={phase} locked={section.locked}
        stuck={selected === id || section.kind === "search"} label={t("7lLCjZ", { categoryName: name })} preview={<PreviewStack framed total={stickers.length}
          items={stickers.slice(0, 3).map((sticker) => <StickerImage key={sticker.id} sticker={sticker} size={20} play={false} />)} />} onToggle={() => fold.toggle(id)} />}
      {(!folded || phase === "closing") && (stickers.length ? <div className="stickerGrid">
        {stickers.map((sticker) => {
          const inspected = at?.id === sticker.id && at.section === id;
          return <StickerTile key={sticker.id} sticker={sticker} inspected={inspected} hidden={!!section.locked} lock={!section.locked && locked(sticker)} choose={choose}
            play={animate !== "never" && (inspected || (animate === "always" && !wide))} onInspect={() => inspect({ section: id, id: sticker.id })} />;
        })}
        {create && id === guildId && <button type="button" className="stickerItem stickerCreate" data-inspected={at?.id === CREATE} aria-label={t("UwF+Cw")}
          onMouseMove={() => inspect({ section: id, id: CREATE })} onFocus={() => inspect({ section: id, id: CREATE })} onClick={create}>
          <CreateGlyph size={36} />
          <Text tag="span" variant="body-xs/normal" color="interactive-text-active">{t("+nEuqr")}</Text>
        </button>}
      </div> : <GuildPrompt id={id} close={close} />)}
      {section.locked ? !next && <div data-fold-end><NitroDivider bottom /></div> : next && <div data-fold-end><NitroDivider /></div>}
    </section>;
  })}</div>;
}
