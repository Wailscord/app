import { fuzzy } from "@/utils/fuzzy";
import type { AppGroup } from "../launcherCommands";
import type { SlashCommand } from "./commands";

export function commandSearchRank(command: SlashCommand, query: string, terminated = false): number {
  const name = command.name.toLocaleLowerCase();
  const display = command.displayName === command.name ? name : command.displayName.toLocaleLowerCase();
  if (terminated) return name === query || display === query || name.startsWith(`${query} `) || display.startsWith(`${query} `) ? 0 : -1;
  if (name.startsWith(query) || display.startsWith(query)) return 0;
  const split = query.indexOf(" ");
  if (split > 0) {
    const first = query.slice(0, split), rest = query.slice(split);
    if (name.startsWith(first) && name.startsWith(rest, name.indexOf(" ")) ||
      display.startsWith(first) && display.startsWith(rest, display.indexOf(" "))) return 1;
  }
  if (name.includes(query) || display.includes(query)) return 2;
  let partial = false;
  for (const option of command.options) {
    if (option.name.startsWith(query) || option.name_localized?.startsWith(query)) return 3;
    if (split > 0 && (matchOption(name, option, query) || display !== name && matchOption(display, option, query))) return 3;
    if (option.name.includes(query) || option.name_localized?.includes(query)) partial = true;
  }
  if (partial) return 4;
  const raw = command.path.at(-1) ?? command.root;
  const description = command.description.toLocaleLowerCase();
  const original = raw.description === command.description ? description : raw.description.toLocaleLowerCase();
  if (description.includes(query) || original.includes(query)) return 7;
  if (fuzzy(query, name) || display !== name && fuzzy(query, display)) return 9;
  if (command.options.some((o) => fuzzy(query, o.name) || o.name_localized && fuzzy(query, o.name_localized))) return 10;
  return fuzzy(query, description) || original !== description && fuzzy(query, original) ? 12 : -1;
}

function matchOption(name: string, option: SlashCommand["options"][number], query: string) {
  if (!query.startsWith(name) || query[name.length] !== " ") return false;
  const suffix = query.slice(name.length + 1);
  return option.name.startsWith(suffix) || option.name_localized?.startsWith(suffix);
}

export function appSearchRank({ name, description }: { name: string; description?: string }, text: string) {
  const lower = name.toLocaleLowerCase();
  return lower.startsWith(text) ? 5 : lower.includes(text) ? 6 : description?.toLocaleLowerCase().includes(text) ? 8 : fuzzy(text, lower) ? 11 : -1;
}

export function suggestedCommands(groups: ReadonlyMap<string, AppGroup>, query: string, botId?: string): SlashCommand[] {
  const colon = query.indexOf(":");
  const space = colon < 0 ? -1 : query.lastIndexOf(" ", colon);
  const path = colon < 0 ? query : query.slice(0, space < 0 ? colon : space);
  const prefix = path.split(" ", 3).join(" ").trimEnd();
  const terminated = prefix.length < query.length;
  const text = prefix.toLocaleLowerCase();
  const rows: { command: SlashCommand; score: number }[] = [];
  for (const { app, commands } of groups.values()) {
    if (!commands.length || botId != null && app.bot?.id !== botId) continue;
    const appScore = terminated ? -1 : appSearchRank(app, text);
    for (const command of commands) {
      let score = commandSearchRank(command, text, terminated);
      if (appScore >= 0 && (score < 0 || score > appScore)) score = appScore;
      if (score >= 0) rows.push({ command, score });
    }
  }
  rows.sort((a, b) => a.score - b.score || a.command.displayName.localeCompare(b.command.displayName));
  if (rows.length > 20) rows.length = 20;
  return rows.map((row) => row.command);
}
