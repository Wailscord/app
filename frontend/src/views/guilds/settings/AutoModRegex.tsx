import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { Text, Tooltip } from "@/components/common";
import { t, tx } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { checkRegexPatterns, type RegexError } from "@/stores/actions/autoMod";
import { regexError, type RuleInput } from "@/stores/actions/autoModRules";
import { helpLink } from "@/views/settings/DataUsage";

const article = "4413305239191";
const example = "^b(a|@)d$\nw(o|0)rd(s|$)";
const limit = 10;

interface History { steps: string[][]; index: number }

function usePatternHistory(initial: string[], changed: (patterns: string[]) => void) {
  const [{ steps, index }, setHistory] = useState<History>({ steps: [initial], index: 0 });
  const apply = (next: History) => { setHistory(next); changed(next.steps[next.index]); };
  return {
    patterns: steps[index],
    set: (patterns: string[]) => apply({ steps: [...steps.slice(0, index + 1), patterns], index: index + 1 }),
    move: (by: number) => {
      const next = index + by;
      if (next >= 0 && next < steps.length) apply({ steps, index: next });
    },
  };
}

function Marked({ value, error }: { value: string; error: RegexError }) {
  const start = error.offset ?? 0, end = start + (error.length ?? value.length);
  return <>{value.slice(0, start)}<mark>{value.slice(start, end)}</mark>{value.slice(end)}</>;
}

function PatternChip({ value, error, selected, change, remove, done }: {
  value: string; error?: RegexError; selected: boolean; change: (value: string) => void; remove: () => void; done: () => void;
}) {
  const [draft, setDraft] = useState<string>();
  const finish = () => {
    if (draft === undefined) return;
    setDraft(undefined);
    if (!draft.trim()) remove();
    else if (draft !== value) change(draft);
  };
  if (draft !== undefined) return <input className="autoModPattern" autoFocus value={draft} aria-label={t("dnunm+")} spellCheck={false}
    onChange={(event) => setDraft(event.currentTarget.value)} onBlur={finish} onKeyDown={(event) => {
      if (event.key !== "Enter" && event.key !== "Tab" && !(event.key === "Backspace" && !draft.trim())) return;
      event.preventDefault();
      event.stopPropagation();
      finish();
      done();
    }} />;
  return <Tooltip text={error?.message} shouldShow={!!error} position="top">
    <span className="autoModPattern" data-error={!!error || undefined} data-selected={selected || undefined}>
      <button type="button" onClick={(event) => { event.stopPropagation(); setDraft(value); }}>{error ? <Marked value={value} error={error} /> : value}</button>
      <button type="button" aria-label={`${t("N86XcP")} ${value}`} onClick={(event) => { event.stopPropagation(); remove(); }}><XSmallIcon size="xxs" /></button>
    </span>
  </Tooltip>;
}

function useRegexCheck(guildId: string, draft: RuleInput, patterns: string[], typed: string) {
  const [errors, setErrors] = useState<RegexError[]>([]);
  const [typedError, setTypedError] = useState<RegexError>();
  const rule = useRef(draft);
  rule.current = draft;
  useEffect(() => {
    let current = true;
    checkRegexPatterns(guildId, rule.current, patterns).then((next) => { if (current) setErrors(next); }, () => { if (current) setErrors([]); });
    return () => { current = false; };
  }, [guildId, patterns]);
  useEffect(() => {
    setTypedError(undefined);
    if (typed.length < 3) return;
    let current = true;
    const timer = setTimeout(() => {
      checkRegexPatterns(guildId, rule.current, [typed]).then(([error]) => { if (current) setTypedError(error); }, () => undefined);
    }, 1000);
    return () => { current = false; clearTimeout(timer); };
  }, [guildId, typed]);
  return { errors, typedError };
}

export function RegexPatterns({ guildId, draft, disabled, onChange }: {
  guildId: string; draft: RuleInput; disabled: boolean; onChange: (patterns: string[]) => void;
}) {
  const { patterns, set, move } = usePatternHistory(draft.trigger_metadata.regex_patterns ?? [], onChange);
  const [typed, setTyped] = useState("");
  const [selected, setSelected] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { errors, typedError } = useRegexCheck(guildId, draft, patterns, typed);
  const add = () => {
    const pattern = typed.trim();
    if (!pattern) return false;
    set([...patterns, pattern]);
    setTyped("");
    return true;
  };
  const erase = () => {
    const last = patterns.at(-1);
    if (selected) set([]);
    else if (!typed.trim() && last !== undefined) {
      setTyped(last);
      set(patterns.slice(0, -1));
    } else return false;
    setSelected(false);
    return true;
  };
  const keyDown = (event: KeyboardEvent) => {
    const command = event.metaKey || event.ctrlKey;
    let handled = false;
    if (event.key === "Enter" || event.key === "Tab") handled = add();
    else if (event.key === "Backspace") handled = erase();
    else if (event.key === "Escape" && selected) { setSelected(false); handled = true; }
    else if (event.key === "a" && command && !typed && patterns.length) { setSelected(true); handled = true; }
    else if (command && !typed && (event.key === "z" || event.key === "y")) { move(event.key === "y" || event.shiftKey ? 1 : -1); handled = true; }
    else if (event.key.length === 1) setSelected(false);
    if (!handled) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const paste = (event: ClipboardEvent) => {
    const lines = event.clipboardData.getData("text").split(/[\n\t\r\f\v]/).map((line) => line.trim()).filter(Boolean);
    if (lines.length < 2) return;
    event.preventDefault();
    set([...patterns, ...lines]);
  };
  const problem = regexError(patterns) ?? errors.find((error) => !error.pattern)?.message ?? typedError?.message;
  const invalid = !!problem || errors.length > 0;
  return <div className="autoModRegex">
    <div className="autoModPatterns" onClick={() => input.current?.focus()}>
      {patterns.map((pattern, index) => <PatternChip key={`${index}:${pattern}`} value={pattern} selected={selected} error={errors.find((error) => error.pattern === pattern)}
        change={(value) => set(patterns.map((item, i) => i === index ? value : item))} remove={() => set(patterns.filter((_, i) => i !== index))}
        done={() => input.current?.focus()} />)}
      <input ref={input} value={typed} disabled={disabled} spellCheck={false} aria-label={t("dnunm+")} aria-invalid={invalid} placeholder={patterns.length ? undefined : example}
        onChange={(event) => setTyped(event.currentTarget.value)} onKeyDown={keyDown} onPaste={paste} onBlur={() => { add(); setSelected(false); }} />
      <Text variant="body-xs/normal" color="text-muted" className="autoModCount">{patterns.length}/{limit}</Text>
    </div>
    <Text variant="body-xs/medium" color={invalid ? "text-feedback-critical" : "text-muted"} role={invalid ? "alert" : undefined}>
      {problem ?? tx(invalid ? "jKYAPu" : "PGC/AJ", { helpArticle: article, $link: helpLink })}
    </Text>
  </div>;
}
