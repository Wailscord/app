import { Fragment, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { setting, useUserSetting } from "@/stores/userSettings";
import { isMac } from "@/keybinds";
import { isAndroid } from "@/platform/phone";
import { useLocalPrefs } from "@/views/settings/prefs";
import { useEditorMenu } from "./EditorMenu";
import { learnedRanges } from "./spelling";
import { domToOffset, placeSelection, readCaret, readValue, selectionRange, ZERO_WIDTH } from "./dom";
import { FormatToolbar } from "./FormatToolbar";
import { indentCode, toggleFormat, type Format } from "./formatting";
import { convertEmojiNames } from "./emojiNames";
import { deleteAt, overflowStart, replaceRange, snapCaret, snapRange, type DeleteUnit, type EditResult } from "./ops";
import { pastedFiles } from "./pastedFiles";
import { Pill } from "./Pill";
import { editorDocument, type Segment, type SoundmojiDraft, type TokenRange } from "./tokens";

export interface EditorHandle {
  focus(): void;
  insert(text: string, range?: [number, number]): void;
  caret(): number;
  element(): HTMLElement | null;
  selectOverflow?(): void;
}

export interface EditorProps {
  value: string;
  onChange(value: string, caret: number): void;
  onCaret?(caret: number): void;
  onKeyDown?(e: KeyboardEvent<HTMLElement>): void;
  activeSuggestion?: number;
  soundmoji?: SoundmojiDraft;
  resolveEmoji?(name: string): string | undefined;
  onPasteFiles?(files: File[]): void;
  onPasteText?(text: string): boolean;
  highlightOverflowAfter?: number;
  onFocus?(): void;
  onBlur?(): void;
  placeholder: string;
  ariaLabel: string;
  singleLine?: boolean;
  compose?: boolean;
  disabled?: boolean;
  guildId: string | null;
  ref?: Ref<EditorHandle>;
}

const DELETE_UNITS: Record<string, [boolean, DeleteUnit]> = {
  deleteContentBackward: [false, "char"],
  deleteContentForward: [true, "char"],
  deleteWordBackward: [false, "word"],
  deleteWordForward: [true, "word"],
  deleteSoftLineBackward: [false, "line"],
  deleteHardLineBackward: [false, "line"],
  deleteSoftLineForward: [true, "line"],
  deleteHardLineForward: [true, "line"],
};

function renderLine(segments: Segment[], guildId: string | null, learned: ReadonlySet<string>, overflow: number,
  replace: (segment: { start: number; raw: string }, text: string) => void): ReactNode[] {
  const out: ReactNode[] = [];
  segments.forEach((s, i) => {
    if (s.kind === "text") {
      if (!learned.size && overflow >= s.start + s.text.length) {
        out.push(<span key={`${i}:0`} data-start={s.start} data-len={s.text.length} className={s.className}>{s.text}</span>);
        return;
      }
      let at = 0;
      const piece = (end: number, spellCheck?: boolean) => {
        if (end <= at) return;
        out.push(<span key={`${i}:${at}`} data-start={s.start + at} data-len={end - at} spellCheck={spellCheck}
          className={s.className} data-overflow={s.start + at >= overflow || undefined}>{s.text.slice(at, end)}</span>);
        at = end;
      };
      const emit = (end: number, spellCheck?: boolean) => {
        if (s.start + at < overflow && s.start + end > overflow) piece(overflow - s.start, spellCheck);
        piece(end, spellCheck);
      };
      if (learned.size) {
        for (const { start, end } of learnedRanges(s.text, learned)) {
          emit(start);
          emit(end, false);
        }
      }
      emit(s.text.length);
      return;
    }
    if (i === 0) out.push(<span key="zb" data-start={s.start} data-len={0} data-zw="">{ZERO_WIDTH}</span>);
    out.push(
      <span key={i} className={`inlineElement ${s.className ?? ""}`} contentEditable={false} data-start={s.start} data-len={s.raw.length} data-raw={s.raw} data-pill="" data-overflow={s.start >= overflow || undefined}>
        <Pill token={s} guildId={guildId} replace={(text) => replace(s, text)} />
      </span>,
    );
    if (segments[i + 1]?.kind !== "text") {
      const end = s.start + s.raw.length;
      out.push(<span key={`za${i}`} data-start={end} data-len={0} data-zw="">{ZERO_WIDTH}</span>);
    }
  });
  return out;
}

type EditorChange = EditResult & { start?: number };

interface History {
  past: EditorChange[];
  future: EditorChange[];
  lastPush: number;
  typingCaret: number | null;
}

interface Composition { value: string; range: [number, number] }

interface Ctx {
  root: { current: HTMLDivElement | null };
  valueRef: { current: string };
  ranges: TokenRange[];
  composition: { current: Composition | null };
  remount(caret?: number): void;
  lastRange: { current: [number, number] | null };
  pendingSelection: { current: EditorChange | null };
  history: { current: History };
  onChange(value: string, caret: number): void;
  resolveEmoji: EditorProps["resolveEmoji"];
  disabled: boolean;
}

function currentCaret(ctx: Ctx): number {
  const el = ctx.root.current;
  if (el && ctx.composition.current) return readCaret(el) ?? ctx.valueRef.current.length;
  return el == null ? ctx.valueRef.current.length : (selectionRange(el)?.[1] ?? ctx.valueRef.current.length);
}

function currentRange(ctx: Ctx): [number, number] {
  const r = ctx.root.current == null ? null : selectionRange(ctx.root.current);
  const range = r ?? ctx.lastRange.current;
  return range == null ? [ctx.valueRef.current.length, ctx.valueRef.current.length] : snapRange(ctx.valueRef.current, range[0], range[1], ctx.ranges);
}

function commit(ctx: Ctx, next: EditorChange, coalesce = false, before = currentRange(ctx)) {
  if (ctx.disabled || ctx.composition.current != null) return;
  const h = ctx.history.current;
  const now = Date.now();
  if (ctx.valueRef.current !== next.value) {
    if (!coalesce || before[0] !== before[1] || h.typingCaret !== before[1] || now - h.lastPush > 800) {
      h.past.push({ value: ctx.valueRef.current, start: before[0], caret: before[1] });
      if (h.past.length > 100) h.past.shift();
    }
    h.future.length = 0;
    h.lastPush = now;
    h.typingCaret = coalesce ? next.caret : null;
    ctx.pendingSelection.current = next;
  } else if (ctx.root.current != null) {
    placeSelection(ctx.root.current, next.start ?? next.caret, next.caret);
  }
  ctx.onChange(next.value, next.caret);
}

function insertTyped(ctx: Ctx, text: string, [a, b]: [number, number], coalesce = false) {
  const typed = replaceRange(ctx.valueRef.current, a, b, text);
  const converted = ctx.resolveEmoji && convertEmojiNames(typed, a, ctx.resolveEmoji);
  commit(ctx, converted ?? typed, coalesce && !converted, [a, b]);
  if (converted) ctx.history.current.past.push(typed);
}

function followKeyboard(ctx: Ctx) {
  const el = ctx.root.current;
  if (!isAndroid || !el) return;
  if (!ctx.composition.current) {
    ctx.remount(ctx.lastRange.current?.[1] ?? ctx.valueRef.current.length);
    return;
  }
  const value = readValue(el);
  if (value === ctx.valueRef.current) return;
  ctx.valueRef.current = value;
  ctx.onChange(value, readCaret(el) ?? value.length);
}

function endComposition(ctx: Ctx): number | undefined {
  const { current: before } = ctx.composition;
  const el = ctx.root.current;
  ctx.composition.current = null;
  if (!before || !el) return;
  const value = readValue(el);
  const caret = (isAndroid ? readCaret(el) : undefined) ?? value.length - (before.value.length - before.range[1]);
  ctx.remount();
  ctx.valueRef.current = before.value;
  if (value === before.value) ctx.pendingSelection.current = { value, caret };
  else commit(ctx, { value, caret: Math.max(0, caret) }, false, before.range);
  ctx.valueRef.current = value;
  return caret;
}

function undo(ctx: Ctx, redo: boolean) {
  const h = ctx.history.current;
  const entry = (redo ? h.future : h.past).pop();
  if (entry == null) return;
  h.typingCaret = null;
  const [start, caret] = currentRange(ctx);
  (redo ? h.past : h.future).push({ value: ctx.valueRef.current, start, caret });
  ctx.pendingSelection.current = entry;
  ctx.onChange(entry.value, entry.caret);
}

function replacementRange(ctx: Ctx, e: InputEvent): [number, number] | null {
  const el = ctx.root.current;
  if (el == null || !e.inputType.startsWith("insertReplacement")) return null;
  const r = e.getTargetRanges()[0];
  if (r == null) return null;
  return snapRange(ctx.valueRef.current, domToOffset(el, r.startContainer, r.startOffset), domToOffset(el, r.endContainer, r.endOffset), ctx.ranges);
}

function handleBeforeInput(ctx: Ctx, e: InputEvent) {
  if (ctx.composition.current != null || e.isComposing || e.inputType === "insertCompositionText" || e.inputType === "deleteCompositionText") return;
  e.preventDefault();
  const editor = ctx.root.current;
  if (ctx.disabled || !editor || e.currentTarget !== editor || editor !== editor.ownerDocument.activeElement || e.inputType === "insertFromComposition") return;
  if (e.inputType === "historyUndo" || e.inputType === "historyRedo") return undo(ctx, e.inputType === "historyRedo");
  const v = ctx.valueRef.current;
  const range = replacementRange(ctx, e) ?? currentRange(ctx);
  const [a, b] = range;
  if (e.inputType.startsWith("insert")) {
    const text = e.inputType === "insertParagraph" || e.inputType === "insertLineBreak" ? "\n" : (e.data ?? e.dataTransfer?.getData("text/plain") ?? "");
    if (text !== "") insertTyped(ctx, text.replaceAll(/\r\n?/g, "\n"), range, e.inputType === "insertText");
    return;
  }
  if (!e.inputType.startsWith("delete")) return;
  if (a !== b) return commit(ctx, replaceRange(v, a, b, ""), false, range);
  const unit = DELETE_UNITS[e.inputType];
  if (unit != null) commit(ctx, deleteAt(v, a, unit[0], unit[1], ctx.ranges), false, range);
}

function useEditorEffects(ctx: Ctx, onCaret: ((caret: number) => void) | undefined) {
  useLayoutEffect(() => {
    const el = ctx.root.current;
    const pending = ctx.pendingSelection.current;
    if (el == null || pending == null) return;
    const { start, caret } = pending;
    const snapped = snapCaret(ctx.valueRef.current, caret, ctx.ranges);
    const range: [number, number] = start == null || start === caret
      ? [snapped, snapped]
      : snapRange(ctx.valueRef.current, start, caret, ctx.ranges);
    ctx.pendingSelection.current = null;
    ctx.lastRange.current = range;
    if (el.ownerDocument.activeElement !== el) el.focus({ preventScroll: true });
    placeSelection(el, ...range);
    onCaret?.(range[1]);
  });
  useLayoutEffect(() => {
    const el = ctx.root.current;
    if (el == null) return;
    const controller = new AbortController();
    const outsideLines = () => el.ownerDocument.getSelection()?.anchorNode === el;
    const settle = () => {
      if (el !== el.ownerDocument.activeElement || ctx.composition.current != null) return;
      const r = selectionRange(el);
      if (r == null) return;
      ctx.lastRange.current = r;
      const snapped = snapCaret(ctx.valueRef.current, r[1], ctx.ranges);
      if (r[0] === r[1] && (outsideLines() || snapped !== r[1])) placeSelection(el, snapped);
      onCaret?.(snapped);
    };
    if (outsideLines()) settle();
    el.ownerDocument.addEventListener("selectionchange", settle, { signal: controller.signal });
    el.addEventListener("focus", settle, { signal: controller.signal });
    el.addEventListener("beforeinput", (e) => handleBeforeInput(ctx, e), { signal: controller.signal });
    return () => controller.abort();
  });
}

function composingKey(e: KeyboardEvent<HTMLElement>, composing: boolean): boolean {
  if (!composing && !e.nativeEvent.isComposing && e.keyCode !== 229) return false;
  e.stopPropagation();
  return true;
}

function applyFormat(ctx: Ctx, format: Format) {
  const before = currentRange(ctx);
  commit(ctx, toggleFormat(ctx.valueRef.current, ...before, format), false, before);
}

function formatKey(ctx: Ctx, e: KeyboardEvent<HTMLElement>): boolean {
  if (ctx.disabled || e.altKey || !ctx.valueRef.current) return false;
  if (e.key === "Tab" && !e.metaKey && !e.ctrlKey) {
    const before = currentRange(ctx);
    const next = indentCode(ctx.valueRef.current, ...before, e.shiftKey);
    if (!next) return false;
    e.preventDefault();
    if (next.value !== ctx.valueRef.current) commit(ctx, next, false, before);
    return true;
  }
  if (e.metaKey !== isMac || e.ctrlKey === isMac) return false;
  const key = e.key.toLowerCase();
  const format = e.shiftKey ? (key === "s" ? "strikethrough" : undefined)
    : key === "b" ? "bold" : key === "i" ? "italics" : key === "u" ? "underline" : undefined;
  if (!format) return false;
  e.preventDefault();
  applyFormat(ctx, format);
  return true;
}

function useSurfaceHandlers(ctx: Ctx, props: EditorProps) {
  const menu = useEditorMenu(props);
  return {
    onContextMenu: (event: React.MouseEvent<HTMLDivElement>) => {
      if (ctx.composition.current) return;
      const selection = currentRange(ctx);
      menu(event, selection, ctx.ranges, (text, [a, b], pasted) => {
        if (pasted) insertTyped(ctx, text, [a, b]);
        else commit(ctx, replaceRange(ctx.valueRef.current, a, b, text), false, selection);
      });
    },
    onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
      if (composingKey(e, ctx.composition.current != null) || formatKey(ctx, e)) return;
      if (props.value === "" && (e.key === "Backspace" || e.key === "Delete")) e.preventDefault();
      const key = e.key.toLowerCase();
      if (!ctx.disabled && !e.altKey && (e.metaKey || e.ctrlKey) && (key === "z" || (e.ctrlKey && key === "y"))) {
        e.preventDefault();
        undo(ctx, e.shiftKey || key === "y");
        return;
      }
      props.onKeyDown?.(e);
    },
    onCompositionStart: () => {
      ctx.composition.current = { value: ctx.valueRef.current, range: currentRange(ctx) };
    },
    onInput: () => followKeyboard(ctx),
    onCompositionEnd: () => { endComposition(ctx); },
    onPaste: (e: ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (e.currentTarget !== e.currentTarget.ownerDocument.activeElement || ctx.disabled) return;
      if (e.clipboardData.files.length > 0) {
        const files = props.onPasteFiles && pastedFiles(e.clipboardData);
        if (files?.length) props.onPasteFiles?.(files);
        return;
      }
      const raw = e.clipboardData.getData("text/plain");
      if (props.onPasteText?.(raw)) return;
      const text = raw.replaceAll(/\r\n?/g, "\n");
      if (text !== "" && !ctx.composition.current) insertTyped(ctx, text, currentRange(ctx));
    },
    onDrop: (e: DragEvent<HTMLDivElement>) => e.preventDefault(),
    onCopy: (e: ClipboardEvent<HTMLDivElement>) => copySelection(e.clipboardData, ctx.valueRef.current, currentRange(ctx), e),
    onCut: (e: ClipboardEvent<HTMLDivElement>) => {
      if (e.currentTarget !== e.currentTarget.ownerDocument.activeElement || ctx.disabled) return e.preventDefault();
      const r = currentRange(ctx);
      copySelection(e.clipboardData, ctx.valueRef.current, r, e);
      if (r[0] !== r[1]) commit(ctx, replaceRange(ctx.valueRef.current, r[0], r[1], ""));
    },
  };
}

export function Editor(props: EditorProps) {
  const legacy = useUserSetting(() => setting("textAndImages", "useLegacyChatInput") === true);
  const onChange = props.singleLine
    ? (value: string, caret: number) => props.onChange(value.replaceAll(/[\r\n]/g, " "), caret)
    : props.onChange;
  const Input = legacy ? LegacyEditor : SlateEditor;
  return <Input {...props} onChange={onChange} />;
}

function suggestionAttributes(index?: number) {
  return {
    "aria-autocomplete": "list" as const,
    "aria-controls": index == null ? undefined : "channel-autocomplete",
    "aria-activedescendant": index == null ? undefined : `autocomplete-${index}`,
  };
}

function LegacyEditor(props: EditorProps) {
  const root = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const spellcheck = useLocalPrefs((s) => s.spellcheck);
  const menu = useEditorMenu(props);
  useImperativeHandle(props.ref, () => ({
    focus: () => {
      const el = root.current;
      if (!el || el === el.ownerDocument.activeElement) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    },
    insert: (text, at) => {
      const el = root.current;
      if (el == null || props.disabled || composing.current && !isAndroid) return;
      el.setRangeText(text, at?.[0] ?? el.selectionStart, at?.[1] ?? el.selectionEnd, "end");
      el.focus({ preventScroll: true });
      props.onChange(el.value, el.selectionEnd);
    },
    caret: () => root.current?.selectionEnd ?? props.value.length,
    element: () => root.current,
  }));
  return (
    <textarea
      ref={root}
      role="textbox"
      rows={1}
      aria-multiline={props.singleLine ? false : undefined}
      className="slateTextArea legacyTextArea"
      aria-label={props.ariaLabel}
      {...suggestionAttributes(props.activeSuggestion)}
      disabled={props.disabled}
      value={props.value}
      placeholder={props.placeholder}
      spellCheck={spellcheck}
      onContextMenu={(event) => {
        if (composing.current) return;
        const el = event.currentTarget;
        menu(event, [el.selectionStart, el.selectionEnd], [], (text, [a, b]) => {
          if (composing.current) return;
          el.focus({ preventScroll: true });
          el.setSelectionRange(a, b);
          if (el.ownerDocument.execCommand(text ? "insertText" : "delete", false, text)) return;
          el.setRangeText(text, a, b, "end");
          props.onChange(el.value, el.selectionEnd);
        });
      }}
      onFocus={props.onFocus}
      onBlur={props.onBlur}
      onChange={(e) => props.onChange(e.currentTarget.value, e.currentTarget.selectionEnd)}
      onSelect={(e) => props.onCaret?.(e.currentTarget.selectionEnd)}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; }}
      onKeyDown={(e) => {
        if (!composingKey(e, composing.current)) props.onKeyDown?.(e);
      }}
      onPaste={(e) => {
        if (e.clipboardData.files.length) {
          e.preventDefault();
          const files = props.onPasteFiles && pastedFiles(e.clipboardData);
          if (files?.length) props.onPasteFiles?.(files);
        } else if (props.onPasteText?.(e.clipboardData.getData("text/plain"))) e.preventDefault();
      }}
    />
  );
}

function useEditorValue(ctx: Ctx, { value, soundmoji }: EditorProps) {
  const previousSounds = useRef(soundmoji?.sounds);
  useLayoutEffect(() => {
    if (ctx.valueRef.current !== value && ctx.pendingSelection.current == null) {
      ctx.history.current = { past: [], future: [], lastPush: 0, typingCaret: null };
      ctx.lastRange.current = null;
      if (ctx.composition.current) {
        const focused = ctx.root.current === ctx.root.current?.ownerDocument.activeElement;
        ctx.composition.current = null;
        ctx.remount(focused ? value.length : undefined);
      }
    }
    const el = ctx.root.current;
    const range = ctx.lastRange.current;
    if (previousSounds.current !== soundmoji?.sounds && el && el.ownerDocument.activeElement === el &&
        range && ctx.composition.current == null && ctx.pendingSelection.current == null) {
      ctx.pendingSelection.current = { value, start: range[0], caret: range[1] };
    }
    previousSounds.current = soundmoji?.sounds;
    ctx.valueRef.current = value;
  }, [value, soundmoji?.sounds]);
}

function useEditorHandle(ctx: Ctx, { ref, value }: EditorProps, overflow: number) {
  useImperativeHandle(ref, () => ({
    focus: () => {
      const el = ctx.root.current;
      if (el == null || ctx.disabled || ctx.composition.current != null) return;
      const at = selectionRange(el)?.[1] ?? ctx.lastRange.current?.[1] ?? ctx.valueRef.current.length;
      el.focus();
      placeSelection(el, at);
    },
    insert: (text, at) => {
      if (ctx.composition.current && !isAndroid) return;
      const caret = endComposition(ctx);
      const [a, b] = at ?? (caret == null ? currentRange(ctx) : [caret, caret]);
      commit(ctx, replaceRange(ctx.valueRef.current, a, b, text), false, caret == null ? undefined : [caret, caret]);
    },
    selectOverflow() {
      const el = ctx.root.current;
      if (!el || ctx.disabled || ctx.composition.current != null || overflow >= value.length) return;
      el.focus();
      placeSelection(el, overflow, value.length);
    },
    caret: () => currentCaret(ctx),
    element: () => ctx.root.current,
  }));
}

function SlateEditor(props: EditorProps) {
  const rich = useUserSetting(() => setting("textAndImages", "useRichChatInput") !== false);
  const root = useRef<HTMLDivElement>(null);
  const valueRef = useRef(props.value);
  const { lines, ranges } = useMemo(() => editorDocument(props.value, rich, props.soundmoji), [props.value, rich, props.soundmoji]);
  const overflow = props.highlightOverflowAfter == null ? Infinity : overflowStart(props.value, props.highlightOverflowAfter, ranges);
  const spellcheck = useLocalPrefs((s) => s.spellcheck);
  const learnedWords = useLocalPrefs((s) => s.learnedWords);
  const learned = useMemo(() => new Set(learnedWords), [learnedWords]);
  const [mount, setMount] = useState<{ key: number; caret?: number }>({ key: 0 });
  const rendered = useRef<Node[]>([]);
  const ctx: Ctx = {
    root,
    valueRef,
    remount: (caret) => {
      if (isAndroid) root.current?.replaceChildren(...rendered.current);
      setMount(({ key }) => ({ key: key + 1, caret }));
    },
    ranges,
    lastRange: useRef<[number, number] | null>(null),
    composition: useRef<Composition | null>(null),
    pendingSelection: useRef<EditorChange | null>(null),
    history: useRef<History>({ past: [], future: [], lastPush: 0, typingCaret: null }),
    onChange: props.onChange,
    resolveEmoji: rich ? props.resolveEmoji : undefined,
    disabled: props.disabled === true,
  };
  useEditorValue(ctx, props);
  useLayoutEffect(() => {
    if (mount.caret != null) ctx.pendingSelection.current = { value: valueRef.current, caret: mount.caret };
  }, [mount]);
  useEditorHandle(ctx, props, overflow);
  const replacePill = ({ start, raw }: { start: number; raw: string }, text: string) => {
    if (!ctx.disabled && valueRef.current.startsWith(raw, start)) commit(ctx, replaceRange(valueRef.current, start, start + raw.length, text));
  };
  const content = useRef<ReactNode>(null);
  if (!ctx.composition.current) {
    content.current = lines.map(({ start, length, segments }, i) => <div key={i} data-line="" data-start={start} data-len={length}>
      {length ? renderLine(segments, props.guildId, learned, overflow, replacePill) : <br />}
    </div>);
  }
  useLayoutEffect(() => {
    if (!ctx.composition.current && root.current) rendered.current = [...root.current.childNodes];
  });
  useEditorEffects(ctx, props.onCaret);
  const handlers = useSurfaceHandlers(ctx, props);
  return (
    <div className="slateContainer">
      {props.value === "" && props.placeholder !== "" && <div className="placeholder" aria-hidden>{props.placeholder}</div>}
      <div
        key={isAndroid ? undefined : mount.key}
        ref={root}
        role="textbox"
        aria-multiline={!props.singleLine}
        aria-label={props.ariaLabel}
        aria-disabled={props.disabled || undefined}
        {...suggestionAttributes(props.activeSuggestion)}
        spellCheck={spellcheck}
        contentEditable={props.disabled !== true}
        suppressContentEditableWarning
        className="slateTextArea markup"
        onFocus={props.onFocus}
        onBlur={props.onBlur}
        {...handlers}
      >
        <Fragment key={isAndroid ? mount.key : undefined}>{content.current}</Fragment>
      </div>
      {rich && !ctx.disabled && !props.singleLine && <FormatToolbar root={root} value={props.value} onFormat={(format) => applyFormat(ctx, format)} />}
    </div>
  );
}

function copySelection(data: DataTransfer, value: string, [a, b]: [number, number], e: { preventDefault(): void }) {
  if (a === b) return;
  e.preventDefault();
  data.setData("text/plain", value.slice(a, b));
}
