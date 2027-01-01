import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AnchoredLayer, cx, useClickOutside, useEscapeLayer } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { isPhone } from "@/platform/phone";
import { EmojiPicker } from "@/views/expression";
import type { AutocompleteAction } from "@/views/composer/autocomplete/Autocomplete";
import { EmojiButton } from "@/views/composer/Buttons";
import { Editor, type EditorHandle } from "@/views/composer/editor/Editor";
import { emojiText, handleInputKey, insertSuggestion, Suggestions, useAutocomplete } from "@/views/composer/MessageInput";
import "@/views/composer/composer.css";
import "./richInput.css";

const draftChannel: Channel = { id: "1", type: ChannelType.DM };

interface Props {
  label: string;
  placeholder?: string;
  value: string;
  className?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  onChange(value: string): void;
  onEnter(): void;
}

export function RichInput({ label, placeholder = label, value, className, autoFocus, disabled = false, onChange, onEnter }: Props) {
  const editor = useRef<EditorHandle>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLDivElement>(null);
  const [caret, setCaret] = useState(value.length);
  const [focused, setFocused] = useState(false);
  const [picker, setPicker] = useState(false);
  const { ac, soundmoji } = useAutocomplete(draftChannel, value, caret, focused && !picker, "text");
  const closePicker = () => { setPicker(false); editor.current?.focus(); };
  const refs = useMemo(() => [button], []);
  useClickOutside(refs, () => setPicker(false), picker, ".menuLayer");
  useEscapeLayer(() => picker ? closePicker() : ac.dismiss(), picker || ac.open);
  useEffect(() => { if (autoFocus) editor.current?.focus(); }, [autoFocus]);
  function pick(action: AutocompleteAction) {
    if (ac.trigger) insertSuggestion(editor.current, draftChannel.id, ac.trigger, action);
  }
  return <div ref={root} className={cx("channelTextArea", className)}>
    <div className="scrollableContainer themedBackground"><div className="inner">
      <div className="textArea textAreaSlate">
        <Editor ref={editor} value={value} soundmoji={soundmoji} placeholder={placeholder} ariaLabel={label} guildId={null} disabled={disabled}
          onChange={(text, at) => { onChange(text); setCaret(at); }} onCaret={setCaret}
          onKeyDown={(event: KeyboardEvent<HTMLElement>) => handleInputKey(event, { ac, pick, doSubmit: onEnter, value, caret })}
          activeSuggestion={ac.open ? ac.selected : undefined} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
      </div>
      <div ref={button} className="buttons">
        <EmojiButton active={picker} onClick={() => picker ? closePicker() : setPicker(true)} />
        {picker && <AnchoredLayer target={button} position="top" align="end" spacing={8}>
          {() => <div role="dialog" aria-label={t("lPHwuQ")}><EmojiPicker message guildId={null} channelId={null}
            onSelect={(emoji) => editor.current?.insert(emojiText(emoji))} onClose={closePicker} /></div>}
        </AnchoredLayer>}
      </div>
    </div></div>
    {ac.open && <AnchoredLayer target={root} className="editSuggestions" position="top" align="start" spacing={8} clampHeight>
      {() => <Suggestions ac={ac} pick={pick} />}
    </AnchoredLayer>}
  </div>;
}

export function ProfileComposer({ label, className, submit }: { label: string; className?: string; submit(content: string): Promise<void> }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    const content = value.trim();
    if (busy || !content) return;
    setBusy(true);
    try { await submit(content); setValue(""); } catch { setValue(value); } finally { setBusy(false); }
  }
  return <RichInput className={cx("up-composer", className)} label={label} value={value} disabled={busy} autoFocus={!isPhone()} onChange={setValue} onEnter={() => void send()} />;
}
