import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AnchoredLayer, cx, useClickOutside, useEscapeLayer, useRestoreFocus } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { isMac } from "@/keybinds";
import { EmojiPicker } from "@/views/expression";
import type { AutocompleteAction } from "./autocomplete/Autocomplete";
import { EmojiButton } from "./Buttons";
import { typedEmoji } from "./content";
import { Editor, type EditorHandle } from "./editor/Editor";
import { emojiText, handleInputKey, insertSuggestion, Suggestions, useAutocomplete } from "./MessageInput";
import { CharacterCount } from "./MessageLength";

interface EditInputProps {
  channel: Channel;
  value: string;
  max: number;
  mode: "edit" | "scheduled" | "voiceStatus" | "forward" | "roomNote";
  disabled: boolean;
  onChange(value: string): void;
  submit(): void;
  cancel(): void;
}

export function EditInput({ channel, value, max, mode, disabled, onChange, submit, cancel }: EditInputProps) {
  const editor = useRef<EditorHandle>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLDivElement>(null);
  const [picker, setPicker] = useState(false);
  const [focused, setFocused] = useState(false);
  const [caret, setCaret] = useState(value.length);
  const status = mode === "voiceStatus";
  const note = mode === "roomNote";
  const showCount = value.length >= (note ? max - 10 : max * (status ? 0.5 : 0.9));
  const guildId = channel.guild_id ?? null;
  const { ac, soundmoji } = useAutocomplete(channel, disabled ? "" : value, caret, focused && !disabled && !picker,
    status ? mode : mode === "scheduled" || mode === "forward" ? "text" : "edit");
  const closePicker = () => { setPicker(false); editor.current?.focus(); };
  const refs = useMemo(() => [button], []);
  useClickOutside(refs, () => setPicker(false), picker, ".menuLayer");
  useEscapeLayer(() => {
    if (picker) closePicker();
    else if (ac.open) ac.dismiss();
    else if (!disabled) cancel();
  }, mode === "scheduled" || picker || ac.open);
  useRestoreFocus();
  useLayoutEffect(() => {
    if (mode === "forward") return;
    if (note) {
      queueMicrotask(() => editor.current?.focus());
      return;
    }
    editor.current?.focus();
    anchor.current?.scrollIntoView({ block: "nearest" });
    const scroll = editor.current?.element()?.closest(".scrollableContainer");
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  }, []);
  function pick(action: AutocompleteAction) {
    if (ac.trigger) insertSuggestion(editor.current, channel.id, ac.trigger, action);
  }
  function keyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.key.toLowerCase() === "e" && !e.shiftKey && !e.altKey && (isMac ? e.metaKey : e.ctrlKey)) {
      e.preventDefault();
      setPicker(true);
      return;
    }
    handleInputKey(e, { ac, pick, doSubmit: submit, value, caret });
    if (status && e.key === "Enter") e.preventDefault();
    if (e.defaultPrevented || e.key !== "Escape") return;
    e.preventDefault();
    cancel();
  }
  return <div ref={anchor} className={cx("channelTextArea", showCount && "charCountShowing")}>
    <div className="scrollableContainer themedBackground">
      <div className="inner">
        <div className="textArea textAreaSlate">
          <Editor ref={editor} value={value} soundmoji={soundmoji} resolveEmoji={(name) => typedEmoji(name, channel)} onChange={(text, at) => { onChange(text); setCaret(at); }} onCaret={setCaret} onKeyDown={keyDown}
            singleLine={status} placeholder={status ? t("DUXxBh", { channelName: channel.name }) : note ? t("IAcEEn") : mode === "forward" ? t("ZroO3G") : ""}
            ariaLabel={t(status ? "Fq5lwN" : note ? "IAcEEn" : mode === "forward" ? "ZroO3G" : "ZXE1s4")} guildId={guildId} disabled={disabled}
            activeSuggestion={ac.open ? ac.selected : undefined} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
        </div>
        {!disabled && <div ref={button} className="buttons">
          <EmojiButton active={picker} onClick={() => picker ? closePicker() : setPicker(true)} />
          {picker && <AnchoredLayer target={button} position="top" align="end" spacing={8}>
            {() => <div role="dialog" aria-label={t("lPHwuQ")}><EmojiPicker message guildId={guildId} channelId={channel.id}
              onSelect={(emoji) => editor.current?.insert(emojiText(emoji))} onClose={closePicker} /></div>}
          </AnchoredLayer>}
        </div>}
      </div>
    </div>
    {ac.open && <AnchoredLayer target={anchor} className="editSuggestions" position="top" align="start" spacing={8} clampHeight>
      {() => <Suggestions ac={ac} pick={pick} />}
    </AnchoredLayer>}
    {showCount && <CharacterCount remaining={max - value.length} />}
  </div>;
}
