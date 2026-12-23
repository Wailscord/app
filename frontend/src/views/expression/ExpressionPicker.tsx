import { useEffect, useMemo, useRef, type RefObject } from "react";
import { cx, useClickOutside, useEscapeLayer } from "@/components/common";
import type { SoundboardSound, StickerItem } from "@/discord/types";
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

export type ExpressionView = "gif" | "sticker" | "emoji" | "soundmoji";

export interface ExpressionPickerProps {
  view: ExpressionView;
  initialPackId?: string | null;
  emojiOnly: boolean;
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

const TABS: { view: ExpressionView; key: "6gUTsS" | "nf1s3u" | "Xu3wE3" | "EHlAMc" }[] = [
  { view: "gif", key: "6gUTsS" },
  { view: "sticker", key: "nf1s3u" },
  { view: "emoji", key: "Xu3wE3" },
  { view: "soundmoji", key: "EHlAMc" },
];

function PickerPanel(props: ExpressionPickerProps) {
  const { view, channelId, guildId, onClose, initialPackId } = props;
  const redesign = usePickerRedesign();
  const term = usePickerQuery()[0].trim();
  function selectGif(gif: Gif, insert: boolean, search?: string) {
    if (redesign.enabled) recordGifUse(gif);
    props.onSelectGif(gif, insert, search);
    onClose();
  }
  if (view === "soundmoji") {
    return props.onSelectSound && <SoundmojiPicker channelId={channelId} onSelect={props.onSelectSound} onClose={onClose} />;
  }
  const unified = redesign.unifiedSearch && !props.emojiOnly;
  const search = {
    placeholder: unified ? t("5x+7Jv") : undefined,
    results: unified && term ? <UnifiedSearch primary={view} query={term} channelId={channelId} guildId={guildId} onSelectEmoji={props.onSelectEmoji}
      onSelectSticker={props.onSelectSticker} onSelectGif={selectGif} onClose={onClose} /> : undefined,
    onResultsKeyDown: navigateUnified,
  };
  if (view === "gif") return redesign.enabled ? <GifFrontPicker onSelect={selectGif} {...search} /> : <GifPicker onSelect={selectGif} />;
  if (view === "sticker") return <StickerPicker key={initialPackId} initialPackId={initialPackId} channelId={channelId} guildId={guildId}
    onClose={onClose} onSelect={props.onSelectSticker} {...search} />;
  return <EmojiPicker inTabWrapper initialPackId={initialPackId} guildId={guildId} channelId={channelId} onSelect={props.onSelectEmoji}
    onClose={onClose} {...search} />;
}

export function ExpressionPicker(props: ExpressionPickerProps) {
  const { anchor, onClose } = props;
  const enabled = useSoundmojiTarget(!props.emojiOnly && props.onSelectSound ? props.channelId : undefined);
  const view = props.emojiOnly || (props.view === "soundmoji" && !enabled) ? "emoji" : props.view;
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
        </div>
      </nav>}
      <PickerSearch>
        <PickerPanel {...props} view={view} />
      </PickerSearch>
    </PickerDrawer>
  );
}
