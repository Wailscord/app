import { useEffect, useMemo, useRef, useState } from "react";
import type { Channel } from "@/discord/types";
import { autocompleteCommand, type CommandOption, type CommandOptionValue } from "@/stores/actions/composer";
import { commandPath, optionValue, type CommandFields, type SlashCommand } from "./commands";

export interface Choice { name: string; value: string | number }
interface Entry { choices?: Choice[]; failed?: boolean }

export interface OptionChoices { choices?: Choice[]; failed: boolean }

function request(command: SlashCommand, fields: CommandFields, active: CommandOption, query: string, guildId?: string) {
  const values: CommandOptionValue[] = [];
  for (const option of command.options) {
    const raw = fields.get(option.name);
    if (option.type === 11 || typeof raw !== "string") continue;
    if (option === active) values.push({ type: option.type, name: option.name, value: query, focused: true });
    else if (raw.trim()) {
      const value = optionValue(option, raw.trim(), guildId);
      if (value != null) values.push({ type: option.type, name: option.name, value });
    }
  }
  return values;
}

export function useOptionChoices(channel: Channel, command: SlashCommand, fields: CommandFields, active: CommandOption | undefined, text: string) {
  const known = useRef(new Map<string, Map<string, string | number>>());
  const [entries, setEntries] = useState(() => new Map<string, Entry>());
  const asked = useRef(new Set<string>());
  const lastAt = useRef(0);
  const query = text.trim().toLocaleLowerCase();
  const option = active?.autocomplete ? active : undefined;
  const values = useMemo(() => option && request(command, fields, option, query, channel.guild_id), [command, fields, option, query, channel.guild_id]);
  const key = values && JSON.stringify([option?.name, values]);
  useEffect(() => {
    if (!option || !values || !key || asked.current.has(key)) return;
    const timer = setTimeout(() => {
      lastAt.current = Date.now();
      asked.current.add(key);
      autocompleteCommand(channel, command.root, commandPath(command, values), command.available).then((choices) => {
        const labels = known.current.get(option.name) ?? new Map<string, string | number>();
        for (const { name, value } of choices) labels.set(name, value);
        known.current.set(option.name, labels);
        setEntries((prev) => new Map(prev).set(key, { choices }));
      }).catch(() => {
        asked.current.delete(key);
        setEntries((prev) => new Map(prev).set(key, { failed: true }));
      });
    }, Math.max(0, lastAt.current + 500 - Date.now()));
    return () => clearTimeout(timer);
  }, [key]);
  const entry = key ? entries.get(key) : undefined;
  const state: OptionChoices | undefined = option && { choices: entry?.choices, failed: !!entry?.failed };
  return { state, resolve: (name: string, label: string) => known.current.get(name)?.get(label) };
}
