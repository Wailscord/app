import { useDeferredValue, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cx, useEscapeLayer } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Sticker, StickerItem } from "@/discord/types";
import { useHookRevision } from "@/extensions/hooks";
import { GifIcon, NitroWheelIcon, ReactionIcon, StickerIcon } from "@/icons";
import { t } from "@/i18n";
import { usePickerPacks } from "@/stores/emojiPacks";
import { animateStickers, useUserSetting } from "@/stores/userSettings";
import { openStickerMenu } from "@/views/menus/StickerContextMenu";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { EmojiCell } from "./EmojiCell";
import { chooseEmoji, EmojiThumbnail, Inspector, pickerLocked, useSections, type PickedEmoji } from "./EmojiPicker";
import { favoriteKey, type PickerEmoji } from "./emojiData";
import { GifThumbnails } from "./GifFrontPicker";
import { GifResults } from "./GifGrid";
import type { Gif, GifFavorites } from "./gifs";
import { useGifSearch } from "./gifSearch";
import { navigatePicker } from "./pickerNavigation";
import { ListHeader, NitroDivider, PreviewStack } from "./PickerParts";
import { PickerRail } from "./PickerRail";
import { PickerSection, useCollapsedSections } from "./PickerSection";
import { toggleFavoriteEmoji, usePickerSettings } from "./pickerSettings";
import { RoleEmojiUpsell } from "./RoleEmojiUpsell";
import { StickerImage } from "./StickerImage";
import { useFoldMotion } from "./sectionMotion";
import { ExpressionUpsell } from "./ExpressionUpsell";
import { chooseSticker, StickerInspector } from "./StickerPicker";
import { useStickerPicker } from "./stickers";
import "./stickerPicker.css";
import "./emojiPicker.css";
import "./gifPicker.css";
import "./pickerRedesign.css";

type Kind = "emoji" | "sticker" | "gif";
const KINDS: Kind[] = ["emoji", "sticker", "gif"];
const ICONS = { emoji: ReactionIcon, sticker: StickerIcon, gif: GifIcon };
const noFavorites: string[] = [];
const noGifFavorites: GifFavorites = {};

export function navigateUnified(event: KeyboardEvent<HTMLDivElement>) {
  navigatePicker(event, ".unifiedList :is(.emojiItem, .stickerItem, .gifSend):enabled");
}

type Inspected = { emoji: PickerEmoji } | { sticker: Sticker };

function EmojiMatches({ id, emojis, locked, favorites, current, choose, inspect }: {
  id: string; emojis: PickerEmoji[]; locked: boolean; favorites: Set<string>; current?: PickerEmoji;
  choose(emoji: PickerEmoji, alt: boolean, shift: boolean): void; inspect(item: Inspected): void;
}) {
  return <ul className="unifiedEmojis" role="row">
    {emojis.map((emoji, index) => <EmojiCell key={index} id={`${id}-${index}`} emoji={emoji} locked={locked} lockShown={false} inspected={emoji === current}
      favorite={favorites.has(favoriteKey(emoji))} onInspect={() => inspect({ emoji })}
      onSelect={(event) => choose(emoji, event.altKey, event.shiftKey)} onFavorite={() => toggleFavoriteEmoji(emoji)} />)}
  </ul>;
}

function StickerMatches({ stickers, locked, play, current, choose, inspect }: {
  stickers: Sticker[]; locked: boolean; play: boolean; current?: string;
  choose(sticker: Sticker, favorite: boolean): void; inspect(item: Inspected): void;
}) {
  return <div className="unifiedStickers">
    {stickers.map((sticker) => <button type="button" className="stickerItem" key={sticker.id} data-inspected={current === sticker.id}
      aria-label={locked ? `${sticker.name}, ${t("q1D42l")}` : sticker.name}
      onMouseEnter={() => inspect({ sticker })} onFocus={() => inspect({ sticker })}
      onClick={(event) => choose(sticker, event.altKey)} onContextMenu={(event) => openStickerMenu(event, sticker)}>
      <StickerImage sticker={sticker} size={96} play={play && current === sticker.id} />
    </button>)}
  </div>;
}

function NitroMatches({ label, divided, scoped, children }: { label: string; divided: boolean; scoped: boolean; children: ReactNode }) {
  return <>
    {divided && <NitroDivider />}
    <div className={cx("unifiedNitro", !scoped && "pickerLocked")} role="group" aria-label={label}>
      <ListHeader name={label} icon={<NitroWheelIcon size="xs" color="currentColor" />} locked />
      {children}
    </div>
    {!scoped && <NitroDivider bottom />}
  </>;
}

interface Scope {
  channelId: string;
  guildId: string | null | undefined;
  kinds: Kind[];
  message: boolean;
  stickersAsText?: boolean;
}

const noMatches: never[] = [];

function useMatches(query: string, { channelId, guildId, kinds, message, stickersAsText }: Scope) {
  const revision = useHookRevision();
  const packs = usePickerPacks(true)?.packs;
  const wanted = (kind: Kind) => kinds.includes(kind);
  const { sections, favorites } = useSections(guildId, true, query, false, false, false, packs);
  const { stickerFrecency, favoriteGifs = noGifFavorites } = usePickerSettings();
  const stickers = useStickerPicker(channelId, query, noFavorites, stickerFrecency?.stickers, undefined, stickersAsText);
  const gifs = useGifSearch(wanted("gif") ? query : "", "picker");
  const stickerSections = wanted("sticker") ? stickers.sections : noMatches;
  const found = wanted("emoji") ? sections[0]?.emojis : undefined;
  const emojis = useMemo(() => {
    const ready: PickerEmoji[] = [], locked: PickerEmoji[] = [];
    for (const emoji of found ?? []) (pickerLocked(emoji, { guildId, channelId, message }) ? locked : ready).push(emoji);
    return { ready, locked };
  }, [found, guildId, channelId, message, revision]);
  return {
    emojis, favorites, favoriteGifs, gifs, stickerIndex: stickers.index,
    stickers: {
      ready: stickerSections.find((section) => !section.locked)?.stickers ?? noMatches,
      locked: stickerSections.find((section) => section.locked)?.stickers ?? noMatches,
    },
  };
}

function Rail({ order, shown, active, jump }: { order: Kind[]; shown: Kind[]; active?: Kind; jump(kind: Kind): void }) {
  const names = labels();
  const entries = order.map((kind) => {
    const Icon = ICONS[kind];
    return { id: kind, label: names[kind], kind: "icon" as const, disabled: !shown.includes(kind),
      render: () => <Icon size="custom" width={20} height={20} color="currentColor" /> };
  });
  return <PickerRail entries={entries} active={active ? order.indexOf(active) : -1} onJump={(index) => jump(order[index])} />;
}

const labels = () => ({ emoji: t("T/w5HF"), sticker: t("u3qPjv"), gif: t("uSmpaV") });

function useSectionList(shown: Kind[]) {
  const list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<Kind>();
  const sections = useCollapsedSections("expressionSearchCollapsedSections");
  const fold = useFoldMotion(list, sections);
  const node = (kind: Kind) => list.current?.querySelector<HTMLElement>(`[data-picker-section="${kind}"]`);
  function jump(kind: Kind) {
    if (!sections.isOpen(kind)) sections.setOpen(kind, true);
    if (list.current) list.current.scrollTop = node(kind)?.offsetTop ?? 0;
    setActive(kind);
  }
  function scroll() {
    const el = list.current;
    if (!el) return;
    const end = el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    setActive(end ? shown.at(-1) : shown.findLast((kind) => (node(kind)?.offsetTop ?? 0) <= el.scrollTop + 8));
  }
  return { list, jump, scroll, fold, active: active && shown.includes(active) ? active : shown[0] };
}

function useInspected(primary: Kind, emojis: Split<PickerEmoji>, stickers: Split<Sticker>) {
  const [inspected, inspect] = useState<Inspected>();
  const live = inspected && ("emoji" in inspected ? emojis.ready.includes(inspected.emoji) || emojis.locked.includes(inspected.emoji) :
    stickers.ready.includes(inspected.sticker) || stickers.locked.includes(inspected.sticker));
  if (live) return { ...inspected, inspect };
  if (primary === "emoji") return { emoji: emojis.ready[0] ?? emojis.locked[0], inspect };
  return { sticker: primary === "sticker" ? stickers.ready[0] ?? stickers.locked[0] : undefined, inspect };
}

interface Split<T> {
  ready: T[];
  locked: T[];
}

interface Props {
  primary: Kind;
  scoped: boolean;
  query: string;
  channelId: string;
  guildId: string | null | undefined;
  stickersAsText?: boolean;
  reaction?: boolean;
  burst?: string;
  onSelectEmoji(emoji: PickedEmoji): void;
  onSelectSticker?(sticker: StickerItem): void;
  onSelectGif?(gif: Gif, insert: boolean, search?: string): void;
  onClose(): void;
}

const ignore = () => undefined;

export function UnifiedSearch({ primary, scoped, query: live, channelId, guildId, stickersAsText, reaction = false, burst, onSelectEmoji, onSelectSticker = ignore, onSelectGif = ignore, onClose }: Props) {
  const query = useDeferredValue(live);
  const order = scoped ? [primary] : [primary, ...KINDS.filter((kind) => kind !== primary)];
  const { emojis, favorites, stickers, stickerIndex, gifs, favoriteGifs } = useMatches(query, { channelId, guildId, kinds: order, message: !reaction, stickersAsText });
  const { inspect, ...inspected } = useInspected(primary, emojis, stickers);
  const emoji = "emoji" in inspected ? inspected.emoji : undefined;
  const current = "sticker" in inspected ? inspected.sticker : undefined;
  const [upsell, showUpsell] = useState<"emoji" | "sticker">();
  const [roleOffer, setRoleOffer] = useState<string>();
  const reduced = useReducedMotion();
  const play = useUserSetting(animateStickers) !== "never" && !reduced;
  const has = {
    emoji: emojis.ready.length + emojis.locked.length > 0,
    sticker: stickers.ready.length + stickers.locked.length > 0,
    gif: !gifs.failed && gifs.data?.length !== 0,
  };
  const shown = order.filter((kind) => has[kind]);
  const nav = useSectionList(shown);
  const closeUpsell = () => showUpsell(undefined);
  useEscapeLayer(closeUpsell, !!upsell);
  const pickEmoji = (emoji: PickerEmoji, alt: boolean, shift: boolean) =>
    chooseEmoji(emoji, { guildId, channelId, message: !reaction, onSelect: onSelectEmoji, onClose }, favorites.has(favoriteKey(emoji)), alt, shift, { role: setRoleOffer, nitro: () => showUpsell("emoji") });
  const pickSticker = (sticker: Sticker, favorite: boolean) =>
    chooseSticker(channelId, sticker, favorite, { asText: stickersAsText, onSelect: onSelectSticker, onClose, onLocked: () => showUpsell("sticker") });
  const common = { favorites, current: emoji, choose: pickEmoji, inspect };
  const sticky = { play, current: current?.id, choose: pickSticker, inspect };
  const names = labels();
  const content = {
    emoji: () => <div role="grid" aria-label={names.emoji}>
      <EmojiMatches id="unified-emoji" emojis={emojis.ready} locked={false} {...common} />
      {emojis.locked.length > 0 && <NitroMatches label={t("flJBig")} divided={emojis.ready.length > 0} scoped={scoped}>
        <EmojiMatches id="unified-emoji-nitro" emojis={emojis.locked} locked {...common} />
      </NitroMatches>}
    </div>,
    sticker: () => <>
      <StickerMatches stickers={stickers.ready} locked={false} {...sticky} />
      {stickers.locked.length > 0 && <NitroMatches label={t("ewW6pM")} divided={stickers.ready.length > 0} scoped={scoped}><StickerMatches stickers={stickers.locked} locked {...sticky} /></NitroMatches>}
    </>,
    gif: () => <GifResults gifs={gifs.data ?? []} favorites={favoriteGifs} select={(gif, insert) => onSelectGif(gif, insert, query)} />,
  };
  const allEmojis = emojis.ready.concat(emojis.locked), allStickers = stickers.ready.concat(stickers.locked);
  const preview = {
    emoji: <PreviewStack framed total={allEmojis.length} items={allEmojis.slice(0, 3).map((item) => <EmojiThumbnail key={favoriteKey(item)} emoji={item} />)} />,
    sticker: <PreviewStack framed total={allStickers.length} items={allStickers.slice(0, 3).map((sticker) => <StickerImage key={sticker.id} sticker={sticker} size={20} play={false} />)} />,
    gif: <GifThumbnails gifs={gifs.data ?? []} />,
  };
  return <div className="unifiedSearch" role="group" aria-label={t("bGjkAy")}>
    {!reaction && <Rail order={order} shown={shown} active={nav.active} jump={nav.jump} />}
    <div className="unifiedMain">
      {shown.length === 0 ? <div className="unifiedEmpty body-md/medium">{t("prSmEH")}</div> :
        <div key={query} ref={nav.list} className="unifiedList scroller-base scroller-thin" onScroll={nav.scroll}>
          {shown.map((kind) => {
            const Icon = ICONS[kind];
            return <PickerSection key={kind} id={kind} name={names[kind]} icon={<Icon size="xs" color="currentColor" />} open={scoped || nav.fold.isOpen(kind)}
              phase={nav.fold.phase(kind)} onToggle={scoped ? undefined : () => nav.fold.toggle(kind)} preview={preview[kind]}>
              {content[kind]()}
            </PickerSection>;
          })}
        </div>}
      {current ? <StickerInspector sticker={current} source={stickerIndex.get(current.id)?.section} locked={stickers.locked.includes(current)} /> :
        <Inspector emoji={emoji ?? null} favorite={false} locked={!!emoji && emojis.locked.includes(emoji)} burst={burst} />}
    </div>
    {upsell && <ExpressionUpsell title={t(upsell === "emoji" ? "0+11FF" : "Eukdgl")} text={t(upsell === "emoji" ? "dURIzS" : "sMmd7s")} graphic={upsell}
      close={closeUpsell} buy={() => { onClose(); openNitroPurchase(); }} />}
    {roleOffer && <RoleEmojiUpsell guildId={roleOffer} onClose={() => setRoleOffer(undefined)} onLeave={onClose} />}
  </div>;
}
