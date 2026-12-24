import { Browser } from "@wailsio/runtime";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { ContextMenu, openContextMenu, type MenuEntry } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { isMac } from "@/keybinds";
import { AppService, isMock } from "@/platform/native";
import { getCurrentUserId } from "@/stores/user";
import { setLocalPrefs, useLocalPrefs, useProto } from "@/views/settings/prefs";
import { readPaste, writeSelection } from "./clipboard";
import { domToOffset } from "./dom";
import type { EditorProps } from "./Editor";
import { spellingTarget } from "./spelling";
import type { TokenRange } from "./tokens";

type Selection = [number, number];
type Replace = (text: string, range: Selection, pasted?: boolean) => void;
interface MenuProps {
  selection: Selection;
  text: string;
  target: ReturnType<typeof spellingTarget>;
  signal: AbortSignal;
  replace: Replace;
  attach?: EditorProps["onPasteFiles"];
  pasteText(text: string): void;
  compose: boolean;
  close(): void;
}

function pointerOffset(event: MouseEvent<HTMLElement>, caret: number) {
  const { currentTarget: root, clientX: x, clientY: y } = event;
  if (root.localName === "textarea" || (!x && !y)) return caret;
  const doc = root.ownerDocument;
  const point = doc.caretPositionFromPoint?.(x, y);
  if (point && root.contains(point.offsetNode)) return domToOffset(root, point.offsetNode, point.offset);
  const range = doc.caretRangeFromPoint?.(x, y);
  return range && root.contains(range.startContainer) ? domToOffset(root, range.startContainer, range.startOffset) : caret;
}

export function useEditorMenu({ value, disabled, onPasteFiles, onPasteText, compose }: EditorProps) {
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pending.current?.abort(), [value, disabled]);
  return (event: MouseEvent<HTMLElement>, selection: Selection, pills: TokenRange[], replace: Replace) => {
    if (disabled || !event.isTrusted) return;
    pending.current?.abort();
    pending.current = new AbortController();
    const { signal } = pending.current;
    const account = getCurrentUserId();
    const root = event.currentTarget;
    const current = () => !signal.aborted && root.isConnected && account === getCurrentUserId();
    const [a, b] = selection;
    const offset = pointerOffset(event, a);
    const target = spellingTarget(value, offset, selection, pills);
    openContextMenu(event, (close) => <EditorMenu close={close} signal={signal} target={target}
      text={value.slice(a, b)} selection={selection} compose={compose === true}
      replace={(text, range) => { if (current()) replace(text, range); }}
      pasteText={(text) => { if (current() && !onPasteText?.(text)) replace(text.replaceAll(/\r\n?/g, "\n"), selection, true); }}
      attach={onPasteFiles && ((files) => { if (current()) onPasteFiles(files); })} />);
  };
}

function menuError(error: unknown) {
  showToast(error instanceof Error ? error.message : String(error), { kind: "error" });
}

function useSpelling({ target, replace }: MenuProps) {
  const enabled = useLocalPrefs((s) => s.spellcheck);
  const learned = useLocalPrefs((s) => s.learnedWords);
  const word = target?.word.toLocaleLowerCase();
  const known = word != null && learned.includes(word);
  const [guesses, setGuesses] = useState<string[] | null>(null);
  useEffect(() => {
    if (!target || !enabled || known || !(isMac || isMock)) return;
    let live = true;
    AppService.spellingSuggestions(target.word).then((result) => {
      if (live) setGuesses(result);
    }).catch(menuError);
    return () => { live = false; };
  }, [target, enabled, known]);
  const corrections: MenuEntry[] = [];
  const options: MenuEntry[] = [];
  if (target && word && enabled && (known || guesses != null)) {
    if (!known) guesses?.forEach((guess, index) => corrections.push({
      type: "item", id: `correction-${index}`, label: guess,
      action: () => replace(guess, [target.start, target.end]),
    }));
    options.push({
      type: "item", id: known ? "remove-from-dictionary" : "add-to-dictionary", label: t(known ? "xXqIX0" : "HJmG1G"),
      action: () => setLocalPrefs({ learnedWords: known ? learned.filter((entry) => entry !== word) : [...learned, word] }),
    });
  }
  options.push({ type: "checkbox", id: "spellcheck", label: t("TKkotf"), checked: enabled, action: () => setLocalPrefs({ spellcheck: !enabled }) });
  if (enabled) options.push({ type: "item", id: "languages", label: t("OlOHDH"), action: () => {
    const url = "https://support.discord.com/hc/articles/360000877191";
    if (isMock) window.open(url, "_blank", "noopener,noreferrer");
    else void Browser.OpenURL(url).catch(menuError);
  } });
  return { corrections, options };
}

function useClipboardActions({ selection, text, replace, attach, pasteText }: MenuProps) {
  const [kind, setKind] = useState<"image" | "mixed" | "" | null>(!attach ? "" : isMac || isMock ? null : "image");
  useEffect(() => {
    if (kind !== null) return;
    AppService.editorClipboardKind().then(setKind).catch((error: unknown) => {
      setKind("");
      menuError(error);
    });
  }, [kind]);
  const actions: MenuEntry[] = [];
  if (text) {
    actions.push({ type: "item", id: "cut", label: t("pNPVhe"), shortcut: "mod+X", action: () => {
      void writeSelection(text).then(() => replace("", selection)).catch(menuError);
    } });
    actions.push({ type: "item", id: "copy", label: t("OpuAlK"), shortcut: "mod+C", action: () => { void writeSelection(text).catch(menuError); } });
  }
  function paste(image: boolean) {
    void readPaste(image).then((data) => {
      if (typeof data !== "string") attach?.(data);
      else if (data) pasteText(data);
    }).catch(menuError);
  }
  actions.push({ type: "item", id: "paste", label: t("lMUxVi"), shortcut: "mod+V", disabled: kind == null, action: () => paste(!!kind) });
  if (kind === "mixed") actions.push({ type: "item", id: "paste-as-plain-text", label: t("X92Qnr"), action: () => paste(false) });
  return actions;
}

function EditorMenu(props: MenuProps) {
  const { signal, close } = props;
  useLayoutEffect(() => {
    if (signal.aborted) return close();
    signal.addEventListener("abort", close);
    return () => signal.removeEventListener("abort", close);
  }, [signal, close]);
  const [suggest, setSuggest] = useProto(["textAndImages", "showCommandSuggestions"], true);
  const send = useLocalPrefs((s) => s.submitButtonEnabled);
  const { corrections, options } = useSpelling(props);
  const clipboard = useClipboardActions(props);
  const items: MenuEntry[] = [];
  if (props.compose) {
    items.push({ type: "item", id: "suggestions", label: t("zgxg7v"), children: [
      { type: "checkbox", id: "command-suggestions", label: t("9rJKF7"), checked: suggest, action: () => setSuggest(!suggest) },
    ] });
    items.push({ type: "checkbox", id: "submit-button", label: t("G8XDyj"), checked: send, action: () => setLocalPrefs({ submitButtonEnabled: !send }) });
  }
  if (corrections.length) items.push({ type: "group", items: corrections });
  items.push({ type: "group", items: options }, { type: "group", items: clipboard });
  return <ContextMenu items={items} onClose={close} aria-label={t("NWlDSI")} />;
}
