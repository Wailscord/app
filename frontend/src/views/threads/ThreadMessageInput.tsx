import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { cx } from "@/components/common";
import type { Channel, StickerItem } from "@/discord/types";
import { PlusLargeIcon } from "@/icons";
import { t } from "@/i18n";
import { stopTyping } from "@/stores/actions";
import { canSendSticker } from "@/stores/stickerAccess";
import { validGif } from "@/utils/gif";
import { AttachedSticker } from "@/views/composer/AttachedSticker";
import { ButtonRow, EmojiButton, GifButton, StickerButton } from "@/views/composer/Buttons";
import { emojiText, handleInputKey, insertSuggestion, Suggestions, useAutocomplete } from "@/views/composer/MessageInput";
import { CharacterCount } from "@/views/composer/MessageLength";
import { UploadTray } from "@/views/composer/Uploads";
import type { AutocompleteAction } from "@/views/composer/autocomplete/Autocomplete";
import { useChatBarButtons } from "@/views/composer/chatBar";
import { pasteLongText } from "@/views/composer/content";
import { Editor, type EditorHandle } from "@/views/composer/editor/Editor";
import { registerEditor, toggleCombinedPicker, useComposerStore } from "@/views/composer/store";
import { ExpressionPicker } from "@/views/expression";
import { canInsertSoundmoji, soundmojiText } from "@/views/expression/soundmoji";

export interface FirstMessage { content: string; sticker?: StickerItem }

interface Props {
  channel: Channel;
  tray: string;
  value: string;
  maxLength: number;
  disabled: boolean;
  invalid: boolean;
  onChange(value: string): void;
  onSubmit(message?: FirstMessage): void;
  addFiles?(files: File[]): void;
  pickFiles?(): void;
}

function ThreadPicker({ channel, tray, value, anchor, editor, onSticker, onSubmit }: Pick<Props, "channel" | "tray" | "value" | "onSubmit"> & {
  anchor: RefObject<HTMLElement | null>; editor: RefObject<EditorHandle | null>; onSticker(sticker: StickerItem): void;
}) {
  const view = useComposerStore((s) => s.picker?.channelId === tray ? s.picker.view : undefined);
  if (!view) return null;
  return <ExpressionPicker view={view} emojiOnly={false} guildId={channel.guild_id} channelId={channel.id} anchor={anchor}
    onChangeView={(next) => useComposerStore.getState().togglePicker(tray, next)} onClose={useComposerStore.getState().closePicker}
    onSelectEmoji={(emoji) => editor.current?.insert(emojiText(emoji))}
    onSelectSound={(sound) => {
      if (canInsertSoundmoji(channel.id, sound)) editor.current?.insert(`${value.endsWith(" ") ? "" : " "}${soundmojiText(sound)} `);
    }}
    onSelectGif={(gif, insert) => {
      if (!validGif(gif.url)) return;
      if (insert) editor.current?.insert(value && !value.endsWith(" ") ? ` ${gif.url}` : gif.url);
      else onSubmit({ content: gif.url });
    }}
    onSelectSticker={onSticker} />;
}

export function ThreadMessageInput({ channel, tray, value, maxLength, disabled, invalid, onChange, onSubmit, addFiles, pickFiles }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorHandle>(null);
  const [caret, setCaret] = useState(value.length);
  const [focused, setFocused] = useState(false);
  const buttons = useChatBarButtons(container, false, false);
  const picker = useComposerStore((s) => s.picker?.channelId === tray ? s.picker.view : null);
  const { ac, soundmoji } = useAutocomplete(channel, value, caret, focused && !disabled, "forum");
  useLayoutEffect(() => () => {
    registerEditor(tray, null);
    if (useComposerStore.getState().picker?.channelId === tray) useComposerStore.setState({ picker: null });
    useComposerStore.getState().attachSticker(tray, undefined);
    stopTyping(channel.id);
  }, [tray, channel.id]);
  function selectSticker(sticker: StickerItem, rest = value) {
    if (disabled || !canSendSticker(channel.id, sticker)) return;
    const { uploads, stickers, attachSticker } = useComposerStore.getState();
    if (rest.trim() || uploads[tray]?.length || stickers[tray]) attachSticker(tray, sticker);
    else onSubmit({ content: "", sticker });
  }
  function pick(action: AutocompleteAction) {
    const { trigger } = ac;
    if (!trigger || disabled) return;
    if (action.kind !== "sticker") return insertSuggestion(editor.current, channel.id, trigger, action);
    editor.current?.insert("", [trigger.start, trigger.end]);
    selectSticker(action.sticker, value.slice(0, trigger.start) + value.slice(trigger.end));
  }
  const toggle = useComposerStore.getState().togglePicker;
  const remaining = maxLength - value.length;
  const counting = remaining <= maxLength / 10 || maxLength === 4000 && remaining < 2000;
  return <div ref={container} className={cx("channelTextArea threadCreate-input", invalid && "threadCreate-invalid", counting && "charCountShowing")}>
    <div className="scrollableContainer themedBackground">
      <AttachedSticker channelId={tray} />
      <UploadTray channelId={tray} />
      <div className="inner">
        {pickFiles && <div className="attachWrapper">
          <button type="button" className="attachButton button textAreaButton" aria-label={t("d3+iYs")} disabled={disabled} onClick={pickFiles}>
            <div className="attachButtonInner buttonWrapper"><PlusLargeIcon size="refresh_sm" color="currentColor" className="attachButtonPlus" /></div>
          </button>
        </div>}
        <div className="textArea textAreaSlate">
          <Editor ref={(handle) => { editor.current = handle; registerEditor(tray, handle); }} compose value={value} disabled={disabled}
            guildId={channel.guild_id ?? null} soundmoji={soundmoji} placeholder={t("taZfIC")} ariaLabel={t("taZfIC")}
            activeSuggestion={ac.open ? ac.selected : undefined} onCaret={setCaret}
            onChange={(next, at) => { setCaret(at); onChange(next); }}
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            onPasteFiles={addFiles} onPasteText={addFiles ? (text) => pasteLongText(text, addFiles) : undefined}
            onKeyDown={(event) => handleInputKey(event, { ac, pick, value, caret, doSubmit: () => onSubmit() })} />
        </div>
        {!disabled && <ButtonRow onSubmit={() => onSubmit()} disabled={false}>
          {buttons.gif && <GifButton active={picker === "gif"} onClick={() => toggle(tray, "gif")} />}
          {buttons.sticker && <StickerButton active={picker === "sticker"} onClick={() => toggle(tray, "sticker")} />}
          {buttons.emoji && <EmojiButton active={buttons.combined ? picker != null : picker === "emoji"} onClick={() => buttons.combined ? toggleCombinedPicker(tray) : toggle(tray, "emoji")} />}
        </ButtonRow>}
      </div>
    </div>
    <Suggestions ac={ac} pick={pick} />
    {counting && <CharacterCount remaining={remaining} maximum={maxLength} />}
    {!disabled && <ThreadPicker channel={channel} tray={tray} value={value} anchor={container} editor={editor} onSticker={selectSticker} onSubmit={onSubmit} />}
  </div>;
}
