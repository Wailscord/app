import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { AnchoredLayer, cx, Field, Popout, useClickOutside, useEscapeLayer, useFieldIds } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { AngleBracketsIcon, BoldIcon, EyeIcon, ItalicIcon, QuoteIcon, StrikethroughIcon, UnderlineIcon } from "@/icons";
import { isMac } from "@/keybinds";
import { setting, useUserSetting } from "@/stores/userSettings";
import { EmojiPicker } from "@/views/expression";
import type { AutocompleteAction } from "@/views/composer/autocomplete/Autocomplete";
import { EmojiButton } from "@/views/composer/Buttons";
import { typedEmoji } from "@/views/composer/content";
import { placeSelection, selectionRange } from "@/views/composer/editor/dom";
import { Editor, type EditorHandle } from "@/views/composer/editor/Editor";
import { activeFormats, toggleFormat, type Format } from "@/views/composer/editor/formatting";
import { emojiText, handleInputKey, insertSuggestion, Suggestions, useAutocomplete } from "@/views/composer/MessageInput";
import { CharacterCount } from "@/views/composer/MessageLength";
import "./richTextField.css";

const inline = [["bold", "XI2CUr", BoldIcon], ["italics", "a96YKu", ItalicIcon], ["underline", "PdIYwI", UnderlineIcon], ["strikethrough", "63uDvE", StrikethroughIcon]] as const;
const blocks = [["blockQuote", "svB7eY", QuoteIcon], ["inlineCode", "iBerkZ", AngleBracketsIcon]] as const;
const spoiler = [["spoiler", "F+x38C", EyeIcon]] as const;
const noChannel: Channel = { id: "1", type: ChannelType.DM };

interface Props {
  label: string;
  value: string;
  placeholder: string;
  max: number;
  channel?: Channel;
  toolbar?: "inline" | "full";
  count?: "remaining" | "length";
  unicodeOnly?: boolean;
  disabled?: boolean;
  required?: boolean;
  error?: string;
  className?: string;
  onChange(value: string): void;
}

function Toolbar({ editor, value, caret, blocks: withBlocks, children }: {
  editor: RefObject<EditorHandle | null>; value: string; caret: number; blocks: boolean; children: ReactNode;
}) {
  const element = editor.current?.element();
  const range = element && selectionRange(element);
  const active = activeFormats(value, ...range ?? [caret, caret]);
  function format(kind: Format) {
    const handle = editor.current, root = handle?.element();
    if (!handle || !root) return;
    const next = toggleFormat(value, ...selectionRange(root) ?? [caret, caret], kind);
    handle.insert(next.value, [0, value.length]);
    requestAnimationFrame(() => { const el = handle.element(); if (el) placeSelection(el, next.start, next.caret); });
  }
  const button = ([kind, label, Icon]: (typeof inline | typeof blocks | typeof spoiler)[number]) => <button key={kind} type="button"
    aria-label={t(label)} aria-pressed={active.has(kind)} onClick={() => format(kind)}><Icon size="refresh_sm" /></button>;
  return <div role="toolbar" className="richTextToolbar" onMouseDown={(event) => event.preventDefault()}>
    {inline.map(button)}<span />{withBlocks && blocks.map(button)}{spoiler.map(button)}{children}
  </div>;
}

function InlineEmoji({ guildId, channelId, insert }: { guildId: string | null; channelId: string; insert(text: string): void }) {
  const button = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const refs = useMemo(() => [button], []);
  useClickOutside(refs, close, open, ".menuLayer");
  useEscapeLayer(close, open);
  return <div ref={button} className="buttons">
    <EmojiButton active={open} onClick={() => setOpen(!open)} />
    {open && <AnchoredLayer target={button} position="top" align="end" spacing={8}>
      {() => <div role="dialog" aria-label={t("lPHwuQ")}><EmojiPicker guildId={guildId} channelId={channelId} onSelect={(emoji) => insert(emojiText(emoji))} onClose={close} /></div>}
    </AnchoredLayer>}
  </div>;
}

export function RichTextField({ label, value, placeholder, max, channel = noChannel, toolbar, count = "remaining", unicodeOnly, disabled = false, required, error, className, onChange }: Props) {
  const ids = useFieldIds();
  const editor = useRef<EditorHandle>(null), anchor = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [caret, setCaret] = useState(value.length);
  const legacy = useUserSetting(() => setting("textAndImages", "useLegacyChatInput") === true);
  const guildId = channel.guild_id ?? null;
  const { ac, soundmoji } = useAutocomplete(channel, disabled ? "" : value, caret, focused && !disabled, "text");
  useEscapeLayer(ac.dismiss, ac.open);
  const insert = (text: string) => editor.current?.insert(text);
  function pick(action: AutocompleteAction) {
    if (ac.trigger) insertSuggestion(editor.current, channel.id, ac.trigger, action);
  }
  function keyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Enter" && !ac.open && (isMac ? event.metaKey : event.ctrlKey)) return;
    handleInputKey(event, { ac, pick, value, caret });
  }
  return <Field ids={ids} label={label} disabled={disabled} required={required} error={error}><div className={cx("richTextField", className)} data-toolbar={!!toolbar && !legacy && !disabled} data-disabled={disabled}>
    {toolbar && !legacy && !disabled && <Toolbar editor={editor} value={value} caret={caret} blocks={toolbar === "full"}>
      <Popout position="bottom" align="left" animation="none" renderPopout={({ closePopout }) => <EmojiPicker unicodeOnly={unicodeOnly} guildId={guildId} channelId={channel.id}
        onSelect={(emoji) => insert(emojiText(emoji))} onClose={closePopout} />}><div className="richTextEmoji"><EmojiButton active={false} onClick={() => {}} /></div></Popout>
    </Toolbar>}
    <div ref={anchor} className="channelTextArea">
      <div className="scrollableContainer"><div className="inner">
        <div className="textArea textAreaSlate">
          <Editor ref={editor} value={value} soundmoji={soundmoji} resolveEmoji={(name) => typedEmoji(name, channel)} placeholder={placeholder} ariaLabel={label} guildId={guildId}
            disabled={disabled} activeSuggestion={ac.open ? ac.selected : undefined} onCaret={setCaret} onKeyDown={keyDown} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            onChange={(text, at) => { onChange(text); setCaret(at); }} />
        </div>
        {!toolbar && !disabled && <InlineEmoji guildId={guildId} channelId={channel.id} insert={insert} />}
      </div></div>
      {ac.open && <AnchoredLayer target={anchor} className="editSuggestions" position="top" align="start" spacing={8} clampHeight>{() => <Suggestions ac={ac} pick={pick} />}</AnchoredLayer>}
      {count === "length" ? value && <div className="richTextLength" data-over={value.length > max} aria-hidden>{value.length} / {max}</div> : !disabled && <CharacterCount remaining={max - value.length} />}
    </div>
  </div></Field>;
}
