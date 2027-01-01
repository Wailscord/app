import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { SearchBar, Spinner, Text, TextButton, useEscapeLayer } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Sticker, StickerItem } from "@/discord/types";
import { t, tx } from "@/i18n";
import { isPhone } from "@/platform/phone";
import { ExpressionUpsell } from "./ExpressionUpsell";
import { getGuildStickerAccess } from "@/stores/actions/guildStickers";
import { knownSticker, stickerAvailability, stickerText } from "@/stores/stickerAccess";
import { StickerFormat, stickerURL } from "@/utils";
import { animateStickers, useUserSetting } from "@/stores/userSettings";
import { StickerDialog, useStickerAccess } from "@/views/guilds/settings/StickerDialog";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { useProto } from "@/views/settings/prefs";
import { NitroPill } from "./NitroPill";
import { navigatePicker } from "./pickerNavigation";
import { animationColors, imageColors, type GlowSource } from "./expressionColors";
import { ExpressionInspector } from "./PickerParts";
import { sortExpressions, usePickerPrefs, usePickerRedesign } from "./pickerRedesign";
import { usePickerQuery } from "./PickerSearch";
import { toggleFavoriteSticker, usePickerSettings } from "./pickerSettings";
import { StickerImage } from "./StickerImage";
import { CREATE, CreateGlyph, firstSticker, StickerSections, type InspectedSticker } from "./StickerGrid";
import { StickerRail, StickerSectionIcon } from "./StickerRail";
import { useFoldMotion } from "./sectionMotion";
import { loadStickerAnimation } from "./stickerAnimation";
import { useStickerPicker, type StickerSection } from "./stickers";
import type { FrecencyEntry } from "@/utils/frecency";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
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

const lottieColors = async (src: string) => animationColors(await loadStickerAnimation(src, AbortSignal.timeout(10_000)));

function stickerGlow(sticker: Sticker): GlowSource {
  return { src: stickerURL(sticker, 32, true), load: sticker.format_type === StickerFormat.LOTTIE ? lottieColors : imageColors };
}

export function StickerInspector({ sticker, source, locked }: { sticker?: Sticker; source?: StickerSection; locked?: boolean }) {
  const size = usePickerRedesign().enabled ? 40 : 28;
  if (!sticker) return null;
  return <ExpressionInspector title={sticker.name} locked={locked ?? source?.locked} glow={stickerGlow(sticker)} graphic={<StickerImage sticker={sticker} size={size} play={false} />}
    source={source && <StickerSectionIcon section={source} size={32} />}
    subtitle={source && tx("cZOkbs", { source: source.name, $b: (text, key) => <strong key={key}>{text}</strong> })} />;
}

function EmptySearch({ select }: { select(value: string): void }) {
  return <div className="pickerNoResults">
    <div>{t("zc+LQd")}</div>
    <div className="stickerSuggestions">{suggestions.map((word) => <button key={word} type="button" onClick={() => select(word)}>
      <Text tag="span" variant="body-sm/normal" color="text-default">{word}</Text>
    </button>)}</div>
  </div>;
}

const sampleStickers = ["781323769960202280", "809209266556764241", "818597810047680532", "819129296374595614"];

function EmptyPicker({ buy }: { buy(): void }) {
  const reduced = useReducedMotion();
  const play = useUserSetting(animateStickers) === "always" && !reduced;
  return <div className="stickerEmpty">
    <Text variant="heading-xl/semibold" className="stickerEmptyTitle">{t("HEm04J")}</Text>
    <Text variant="body-md/normal" color="text-default" className="stickerEmptyText">{t("FnNud4")}</Text>
    <div className="stickerSamples">{sampleStickers.map((id) => {
      const sticker = knownSticker(id);
      return sticker && <StickerImage key={id} sticker={sticker} size={80} play={play} />;
    })}</div>
    <NitroButton onClick={buy}>{t("8Sh5fg")}</NitroButton>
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

const noUsage: Record<string, FrecencyEntry> = {};

function useSortedSections(sections: StickerSection[], query: string) {
  const { enabled } = usePickerRedesign();
  const order = usePickerPrefs((state) => state.sort);
  const usage = usePickerSettings().stickerFrecency?.stickers ?? noUsage;
  return useMemo(() => !enabled || query || order === "default" ? sections : sections.map((section) => ({ ...section,
    stickers: sortExpressions(section.stickers, order, { id: (sticker) => sticker.id, name: (sticker) => sticker.name, usage: (sticker) => usage[sticker.id] }) })),
  [sections, enabled, query, order, usage]);
}

function useNavigation(initialPackId: string | null | undefined, sections: StickerSection[], query: string) {
  const list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState("");
  const [lockedOnly, setLockedOnly] = useState(false);
  const [collapsed, setCollapsed] = useProto(collapsedPath, empty);
  const initial = useRef(initialPackId);
  const [jumpTo, jump] = useState<string>();
  const folds = {
    isOpen: (id: string) => !collapsed.includes(id),
    setOpen: (id: string, open: boolean) => setCollapsed(open ? collapsed.filter((key) => key !== id) : [...collapsed, id]),
  };
  const fold = useFoldMotion(list, folds);
  useLayoutEffect(() => {
    const id = jumpTo ?? initial.current;
    if (!id || query || !list.current) return;
    const node = Array.from(list.current.querySelectorAll<HTMLElement>("[data-sticker-section]"))
      .find((el) => el.dataset.stickerSection === id);
    if (!node) return;
    initial.current = null;
    if (collapsed.includes(id)) folds.setOpen(id, true);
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
  return { list, scroll, lockedOnly, jump, selected, collapsed, fold };
}

export function StickerPicker({ channelId, guildId, initialPackId, asText, onSelect, onClose, placeholder, results, onResultsKeyDown }: Props) {
  const [term, setTerm] = usePickerQuery();
  const [inspected, inspect] = useState<InspectedSticker>();
  const [upsell, showUpsell] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const query = results ? "" : term.trim();
  const { guild, access } = useStickerAccess(guildId);
  const { favoriteStickers, stickerFrecency } = usePickerSettings();
  const catalog = useStickerPicker(channelId, query, favoriteStickers?.stickerIds ?? empty,
    stickerFrecency?.stickers, access?.stickers.length === 0 ? guild?.id : undefined, asText);
  const { rail, index, failed, loading, retry } = catalog;
  const sections = useSortedSections(catalog.sections, query);
  const nav = useNavigation(initialPackId, sections, query);
  const reduced = useReducedMotion(), motion = useUserSetting(animateStickers);
  const animate = reduced ? "never" : motion;
  const at = inspected ?? firstSticker(sections, nav.collapsed);
  const item = at && index.get(at.id);
  function change(next: string) {
    setTerm(next);
    inspect(undefined);
    search.current?.focus();
  }
  function jump(id: string) {
    if (query) change("");
    nav.jump(id);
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
  const searchable = loading || failed || query !== "" || sections.some(({ stickers }) => stickers.length > 0);
  return <div className="stickerPicker" id="sticker-picker-tab-panel" role="tabpanel"
    onKeyDown={results ? onResultsKeyDown : (event) => { if (!upsell) navigatePicker(event, ".stickerItem:enabled"); }}>
    <div className="gifHeader" inert={upsell || !searchable}>
      <SearchBar inputRef={search} query={term} onChange={change} size="md" autoFocus={!isPhone()}
        placeholder={inspected && item && !results ? item.sticker.name : placeholder ?? t(searchable ? "dt5h1C" : "Pck/4U")} />
    </div>
    {results ?? <>
      {loading ? <Spinner className="stickerLoading" aria-label={t("pfChQr")} /> : !searchable ? <EmptyPicker buy={buy} /> : <>
        <div className="stickerPickerBody" inert={upsell}>
          <div key={query} className="stickerList scroller-base scroller-thin" ref={nav.list} onScroll={nav.scroll}>
            {failed && <div role="alert"><Text variant="body-sm/normal">{t("O1iRT8")}</Text><TextButton textVariant="body-sm/medium" onClick={retry}>{t("w3ND8L")}</TextButton></div>}
            {!failed && !sections.length && <EmptySearch select={change} />}
            <StickerSections sections={sections} fold={nav.fold} selected={nav.selected} at={at} inspect={inspect} animate={animate}
              choose={choose} close={onClose} create={create} guildId={guildId} locked={(sticker) => !!index.get(sticker.id)?.section.locked} />
          </div>
          <NitroPill text="eontIh" visible={nav.lockedOnly && !query} onOpen={buy} />
        </div>
        <StickerRail sections={query ? rail : sections} selected={query ? undefined : nav.selected} jump={jump} />
        {at?.id === CREATE ? <ExpressionInspector title={t("UwF+Cw")} graphic={<CreateGlyph size={24} />} /> : <StickerInspector sticker={item?.sticker} source={item?.section} />}
      </>}
    </>}
    {upsell && <ExpressionUpsell title={t("Eukdgl")} text={t("sMmd7s")} graphic="sticker" close={dismiss} buy={buy} />}
  </div>;
}
