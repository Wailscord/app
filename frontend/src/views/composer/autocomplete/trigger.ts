import { codeAt } from "../editor/markdown";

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
  for (const [sentinel, type] of SENTINELS) {
    if (!word.startsWith(sentinel)) continue;
    if (codeAt(value, caret) != null) return null;
    const query = word.slice(sentinel.length);
    if (type === "emojis" && (query.length < 2 || query.includes(":"))) return null;
    return { type, query, start, end: caret };
  }
  const inline = /(?:^|\s)@(game|time) ([^@\n]{0,100})$/.exec(value.slice(0, caret));
  if (inline && codeAt(value, caret) == null) {
    const text = inline[2];
    return { type: inline[1] === "game" ? "games" : "timestamps", query: text, start: caret - text.length - 6, end: caret };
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
