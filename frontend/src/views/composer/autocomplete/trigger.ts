import { codeAt } from "../editor/markdown";
import { segmentLine } from "../editor/tokens";

export type AutocompleteType = "mentions" | "channels" | "emojis" | "commands" | "games" | "timestamps" | "reactions";

export interface AutocompleteTrigger {
  type: AutocompleteType;
  query: string;
  start: number;
  end: number;
  botId?: string;
}

const SENTINELS: [string, AutocompleteType][] = [
  ["@", "mentions"],
  ["#", "channels"],
  [":", "emojis"],
];

function sentinelStart(value: string, start: number, caret: number) {
  const last = segmentLine(value.slice(start, caret), start).at(-1);
  if (last?.kind !== "text") return caret;
  const word = last.text;
  for (let at = 0; at < word.length; at++) {
    if ((at === 0 || word[at - 1] === "(") && "@#:".includes(word[at])) return last.start + at;
  }
  return last.start;
}

export function findTrigger(value: string, caret: number, commands: boolean | "subcommands" | "suggestions" = true): AutocompleteTrigger | null {
  if (caret < 1 || caret > value.length) return null;
  if (commands && value.startsWith("/")) {
    const query = value.slice(1, caret);
    if (!/\s/.test(query) || (commands !== true && /^[\p{L}\p{M}\p{N}_-]+(?: [\p{L}\p{M}\p{N}_-]*){1,2}$/u.test(query))) {
      return { type: "commands", query, start: 0, end: caret };
    }
  }
  let start = caret;
  while (start > 0 && !/\s/.test(value[start - 1])) start--;
  const word = value.slice(start, caret);
  if (word.startsWith("+:") && value.length === caret && start === 0 && word.length > 2 && !word.slice(2).includes(":")) {
    return { type: "reactions", query: word.slice(2), start, end: caret };
  }
  start = sentinelStart(value, start, caret);
  const text = value.slice(start, caret);
  for (const [sentinel, type] of SENTINELS) {
    if (!text.startsWith(sentinel)) continue;
    if (codeAt(value, caret) != null) return null;
    const query = text.slice(sentinel.length);
    if (type === "emojis" && (query.length < 2 || query.includes(":"))) return null;
    return { type, query, start, end: caret };
  }
  const inline = /(?:^|\s)@(game|time) ([^@\n]{0,100})$/.exec(value.slice(0, caret));
  if (inline && codeAt(value, caret) == null) {
    const query = inline[2];
    return { type: inline[1] === "game" ? "games" : "timestamps", query, start: caret - query.length - 6, end: caret };
  }
  if (commands === "suggestions") {
    const mention = /^<@!?(\d+)>/.exec(value);
    if (mention) {
      const query = value.slice(mention[0].length, caret).trim();
      if (query && codeAt(value, caret) == null) return { type: "commands", botId: mention[1], query, start: 0, end: caret };
    }
  }
  return null;
}
