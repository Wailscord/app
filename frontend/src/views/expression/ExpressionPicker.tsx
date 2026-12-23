import { useEffect, useMemo, useRef, type RefObject } from "react";
import { cx, useClickOutside, useEscapeLayer } from "@/components/common";
import type { SoundboardSound, StickerItem } from "@/discord/types";
import { applyHooks } from "@/extensions/hooks";
import { ExtensionBoundary } from "@/extensions/Boundary";
import { useContributions } from "@/extensions/registry";
import { t } from "@/i18n";
import { isPhone } from "@/platform/phone";
import { GifPicker } from "./GifPicker";
import type { Gif } from "./gifs";
import { GifFrontPicker } from "./GifFrontPicker";
import { recordGifUse } from "./frequentGifs";
import { PickerSearch, usePickerQuery } from "./PickerSearch";
import { usePickerRedesign } from "./pickerRedesign";
import { usePickerPacks } from "@/stores/emojiPacks";
import { PickerDrawer } from "./PickerDrawer";
import { StickerPicker } from "./StickerPicker";
import { SoundmojiPicker } from "./SoundmojiPicker";
import { useSoundmojiTarget } from "./soundmoji";
import { navigateUnified, UnifiedSearch } from "./UnifiedSearch";
import { EmojiPicker, type PickedEmoji } from "./EmojiPicker";
import "./expressionPicker.css";

type ExtensionView = `extension-${string}`;
export type ExpressionView = "gif" | "sticker" | "emoji" | "soundmoji" | ExtensionView;
const isExtensionView = (view: ExpressionView): view is ExtensionView => view.startsWith("extension-");

export interface ExpressionPickerProps {
  view: ExpressionView;
  initialPackId?: string | null;
  emojiOnly: boolean;
  stickersAsText?: boolean;
  guildId: string | null | undefined;
  channelId: string;
  anchor: RefObject<HTMLElement | null>;
  onSelectEmoji(emoji: PickedEmoji): void;
  onSelectGif(gif: Gif, insert: boolean, search?: string): void;
  onSelectSticker(sticker: StickerItem): void;
  onSelectSound?(sound: SoundboardSound): void;
  onClose(): void;
  onChangeView(view: ExpressionView): void;
}

const TABS = [
  { view: "gif", key: "6gUTsS" },
  { view: "sticker", key: "nf1s3u" },
  { view: "emoji", key: "Xu3wE3" },
  { view: "soundmoji", key: "EHlAMc" },
] as const;

function ExtensionPanel({ view, channelId, onSelectGif, onClose }: ExpressionPickerProps) {
  const tab = useContributions((s) => s.pickerTabs.find((entry) => entry.view === view));
  if (!tab) return null;
  const pick = (insert: boolean) => (url: string) => {
    onSelectGif({ url, src: url, width: 1, height: 1 }, insert);
    onClose();
  };
  const Content = tab.component;
  return <div className="extensionPicker" id={`${view}-picker-tab-panel`} role="tabpanel">
    <ExtensionBoundary ext={tab.ext}>
      <Content channelId={channelId} sendLink={pick(false)} insertLink={pick(true)} close={onClose} />
    </ExtensionBoundary>
  </div>;
}

function PickerPanel(props: ExpressionPickerProps) {
  const { view, channelId, guildId, onClose, initialPackId } = props;
  const redesign = usePickerRedesign();
  const term = usePickerQuery()[0].trim();
  function selectGif(gif: Gif, insert: boolean, search?: string) {
    if (redesign.enabled) recordGifUse(gif);
    props.onSelectGif(gif, applyHooks("gif.insert", insert, { url: gif.url, channelId }), search);
    onClose();
  }
  if (view === "soundmoji") {
    return props.onSelectSound && <SoundmojiPicker channelId={channelId} onSelect={props.onSelectSound} onClose={onClose} />;
  }
  if (isExtensionView(view)) return <ExtensionPanel {...props} />;
  const unified = redesign.unifiedSearch && !props.emojiOnly;
  const search = {
    placeholder: unified ? t("5x+7Jv") : undefined,
    results: unified && term ? <UnifiedSearch primary={view} query={term} channelId={channelId} guildId={guildId} onSelectEmoji={props.onSelectEmoji}
      stickersAsText={props.stickersAsText} onSelectSticker={props.onSelectSticker} onSelectGif={selectGif} onClose={onClose} /> : undefined,
    onResultsKeyDown: navigateUnified,
  };
  if (view === "gif") return redesign.enabled ? <GifFrontPicker onSelect={selectGif} {...search} /> : <GifPicker onSelect={selectGif} />;
  if (view === "sticker") return <StickerPicker key={initialPackId} initialPackId={initialPackId} channelId={channelId} guildId={guildId}
    asText={props.stickersAsText} onClose={onClose} onSelect={props.onSelectSticker} {...search} />;
  return <EmojiPicker inTabWrapper message initialPackId={initialPackId} guildId={guildId} channelId={channelId} onSelect={props.onSelectEmoji}
    onClose={onClose} {...search} />;
}

export function ExpressionPicker(props: ExpressionPickerProps) {
  const { anchor, onClose } = props;
  const enabled = useSoundmojiTarget(!props.emojiOnly && props.onSelectSound ? props.channelId : undefined);
  const extensionTabs = useContributions((s) => s.pickerTabs);
  const missing = props.view === "soundmoji" ? !enabled : isExtensionView(props.view) && !extensionTabs.some((tab) => tab.view === props.view);
  const view = props.emojiOnly || missing ? "emoji" : props.view;
  usePickerPacks(true);
  const redesign = usePickerRedesign().enabled;
  const drawer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (view === "emoji" || isPhone()) return;
    const frame = requestAnimationFrame(() => drawer.current?.querySelector("input")?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [view]);
  useEscapeLayer(onClose);
  const refs = useMemo(() => [drawer, anchor], [anchor]);
  useClickOutside(refs, onClose, true, view === "gif" ? ".menuLayer, .modalOuterContainer, .scrim" : ".menuLayer");
  return (
    <PickerDrawer anchor={anchor} drawer={drawer} channelId={props.channelId} emojiOnly={props.emojiOnly}>
      {!props.emojiOnly && <nav className="expressionNav">
        <div className="navList" role="tablist" aria-label={t("2j4Vgd")}>
          {TABS.map((tab) => (tab.view !== "soundmoji" || enabled) && (
            <button key={tab.view} type="button" role="tab" aria-selected={view === tab.view}
              aria-controls={view === tab.view ? `${tab.view}-picker-tab-panel` : undefined}
              className={cx("navItem navButton", view === tab.view && "navButtonActive")}
              onClick={() => { if (view !== tab.view) props.onChangeView(tab.view); }}>
              {t(tab.view === "soundmoji" && redesign ? "BYt55g" : tab.key)}
            </button>
          ))}
          {extensionTabs.map((tab) => <button key={tab.view} type="button" role="tab" aria-selected={view === tab.view}
            aria-controls={view === tab.view ? `${tab.view}-picker-tab-panel` : undefined}
            className={cx("navItem navButton", view === tab.view && "navButtonActive")}
            onClick={() => { if (view !== tab.view) props.onChangeView(tab.view); }}>{tab.label}</button>)}
        </div>
      </nav>}
      <PickerSearch>
        <PickerPanel {...props} view={view} />
      </PickerSearch>
    </PickerDrawer>
  );
}
