import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Channel, StickerItem } from "@/discord/types";
import { CircleXIcon } from "@/icons";
import { t } from "@/i18n";
import { Markdown, parseMessage } from "@/markdown";
import { animateStickers, getChannel, useUserSetting } from "@/stores";
import { messageContent } from "@/stores/actions/messages";
import { canPostExpression, canSendSticker } from "@/stores/stickerAccess";
import { validGif } from "@/utils/gif";
import { useChatPicker } from "@/views/chat/emojiPackTarget";
import { EmojiButton } from "@/views/composer/Buttons";
import { emojiText, handleInputKey, insertSuggestion, Suggestions, useAutocomplete } from "@/views/composer/MessageInput";
import type { AutocompleteAction } from "@/views/composer/autocomplete/Autocomplete";
import { pasteLongText, prepareContent, typedEmoji } from "@/views/composer/content";
import { Editor, type EditorHandle } from "@/views/composer/editor/Editor";
import { registerComposerShortcuts, registerEditor, toggleCombinedPicker, useComposerStore } from "@/views/composer/store";
import { ExpressionPicker } from "@/views/expression";
import { StickerImage } from "@/views/expression/StickerImage";
import { canInsertSoundmoji, soundmojiText } from "@/views/expression/soundmoji";

interface ExpressionProps {
  channel: Channel;
  editor: RefObject<EditorHandle | null>;
  value: string;
  disabled: boolean;
  onSticker(sticker?: StickerItem): void;
}

export function PostExpressions({ channel, editor, value, disabled, onSticker }: ExpressionProps) {
  const anchor = useRef<HTMLDivElement>(null);
  const { id, guild_id } = channel;
  const picker = useChatPicker(id, guild_id, !disabled);
  useLayoutEffect(() => {
    if (disabled) return;
    return () => {
      if (useComposerStore.getState().picker?.channelId === id) useComposerStore.setState({ picker: null });
    };
  }, [id, disabled]);
  if (disabled) return null;
  const writable = () => editor.current && canPostExpression(getChannel(id));
  return <div ref={anchor} className="postExpressions">
    <EmojiButton active={!!picker} onClick={() => toggleCombinedPicker(id)} />
    {picker && <ExpressionPicker view={picker.view} initialPackId={picker.initialPackId} channelId={id} guildId={guild_id ?? null}
      emojiOnly={false} anchor={anchor} onClose={useComposerStore.getState().closePicker}
      onChangeView={(view) => useComposerStore.getState().togglePicker(id, view)}
      onSelectEmoji={(emoji) => { if (writable()) editor.current?.insert(emojiText(emoji)); }}
      onSelectSound={(sound) => {
        if (writable() && canInsertSoundmoji(id, sound)) editor.current?.insert(`${value.endsWith(" ") ? "" : " "}${soundmojiText(sound)} `);
      }}
      onSelectGif={(gif) => {
        if (writable() && validGif(gif.url)) editor.current?.insert(value && !value.endsWith(" ") ? ` ${gif.url}` : gif.url);
      }}
      onSelectSticker={(sticker) => { if (writable() && canSendSticker(id, sticker)) onSticker(sticker); }} />}
  </div>;
}

interface Props extends Omit<ExpressionProps, "onSticker"> {
  onSticker?: ExpressionProps["onSticker"];
  preview: boolean;
  limit: number;
  sticker?: StickerItem;
  onChange(next: string): void;
  addFiles?(files: File[]): void;
  pickFiles?(): void;
}

export function PostEditor({ channel, value, editor, disabled, preview, limit, sticker, onSticker, onChange, addFiles, pickFiles }: Props) {
  const [caret, setCaret] = useState(value.length);
  const [focused, setFocused] = useState(false);
  const mode = useUserSetting(animateStickers);
  const [hovered, setHovered] = useState(false);
  const description = !onSticker;
  const placeholder = t(description ? "SU/IAE" : "8IPnv1");
  const { ac, soundmoji } = useAutocomplete(channel, value, caret, focused && !preview && !disabled, description ? "edit" : "forum");
  useLayoutEffect(() => {
    if (preview || disabled) {
      setFocused(false);
      return;
    }
    if (!description) return registerComposerShortcuts(channel.id, { upload: pickFiles });
  }, [channel.id, preview, disabled, pickFiles, description]);
  function pick(action: AutocompleteAction) {
    if (!ac.trigger || disabled || !editor.current) return;
    if (action.kind === "sticker") {
      if (!onSticker || !canSendSticker(channel.id, action.sticker)) return;
      editor.current.insert("", [ac.trigger.start, ac.trigger.end]);
      onSticker(action.sticker);
    } else insertSuggestion(editor.current, channel.id, ac.trigger, action);
  }
  return <div className="postMessage">
    {preview ? <div className="postBodyPreview markup">
      <Markdown nodes={parseMessage(messageContent(prepareContent(value.trim(), channel.guild_id ?? null)).content)} channelId={channel.id} guildId={channel.guild_id} />
    </div> : <div className="postEditor">
      <Editor ref={(handle) => {
        editor.current = handle;
        if (!description) registerEditor(channel.id, disabled ? null : handle);
      }} value={value} onChange={(next, at) => { setCaret(at); onChange(next); }} onCaret={setCaret} compose
        resolveEmoji={description ? (name) => typedEmoji(name, channel) : undefined}
        disabled={disabled} guildId={channel.guild_id ?? null} placeholder={placeholder} ariaLabel={description ? t("/mEbGf") : placeholder}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} soundmoji={soundmoji}
        highlightOverflowAfter={value.length > limit ? limit : undefined}
        activeSuggestion={ac.open ? ac.selected : undefined}
        onPasteFiles={addFiles} onPasteText={addFiles ? (text) => pasteLongText(text, addFiles) : undefined}
        onKeyDown={(event) => {
          handleInputKey(event, { ac, pick, value, caret });
          if (event.defaultPrevented || event.key === "ArrowUp" || event.key === "ArrowDown") event.stopPropagation();
        }} />
    </div>}
    <Suggestions ac={ac} pick={pick} />
    {sticker && onSticker && <div className="postSticker" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <StickerImage size={96} sticker={sticker} play={mode === "always" || (mode === "interaction" && hovered)} />
      {!preview && <button type="button" disabled={disabled} aria-label={t("vN7REz")} onClick={() => onSticker()}><CircleXIcon size="sm" /></button>}
    </div>}
  </div>;
}
