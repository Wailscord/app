import { t } from "@/i18n";
import type { ApplicationCommand, CommandOption, CommandOptionValue } from "@/stores/actions/composer";
import type { BuiltinName } from "./builtins";

export interface SlashCommand {
  builtin?: BuiltinName;
  available?: () => boolean;
  root: ApplicationCommand;
  path: CommandOption[];
  name: string;
  displayName: string;
  description: string;
  options: CommandOption[];
}

export function commandLeaves(commands: ApplicationCommand[]): SlashCommand[] {
  const rows: SlashCommand[] = [];
  function collect(root: ApplicationCommand, path: CommandOption[], name: string, displayName: string) {
    const leaf = path.at(-1) ?? root;
    const options = leaf.options ?? [];
    let nested = false;
    for (const option of options) {
      if (option.type !== 1 && option.type !== 2) continue;
      nested = true;
      const next = `${name} ${option.name}`;
      collect(root, [...path, option], next, displayName === name && !option.name_localized ? next : `${displayName} ${option.name_localized ?? option.name}`);
    }
    if (!nested && leaf.type !== 2) rows.push({ root, path, name, displayName, description: leaf.description_localized ?? leaf.description, options });
  }
  for (const root of commands) {
    const display = root.name_localized ?? root.name;
    if (root.type === 1 && root.name.toLowerCase() !== "msg" && display.toLowerCase() !== "msg") collect(root, [], root.name, display);
  }
  return rows.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export type CommandFields = ReadonlyMap<string, string | File>;

export function typedFields(command: SlashCommand, argument: string): Map<string, string> {
  const fields = new Map<string, string>();
  const options = command.options.filter(({ type }) => type !== 11);
  if (!argument) return fields;
  const find = (label: string) => options.find(({ name, name_localized: localized }) => name === label || localized === label);
  const labels = [...argument.matchAll(/(?<!\S)([\p{L}\p{M}\p{N}_-]+):/gu)].filter(([, label]) => find(label));
  if (labels[0]?.index !== 0) return fields.set(options[0]?.name ?? "", argument);
  labels.forEach((match, i) => {
    const option = find(match[1]);
    if (option) fields.set(option.name, argument.slice(match.index + match[0].length, labels[i + 1]?.index).trim());
  });
  return fields;
}

export interface OptionError {
  name: string;
  message: string;
}

type ParsedValue = { value: string | number | boolean } | { error: string };
const snowflake = /^\d{17,20}$/;
const user = /^<@!?(\d{17,20})>$/;
const role = /^<@&(\d{17,20})>$/;
const channel = /^<#(\d{17,20})>$/;

export function optionValue(option: CommandOption, text: string, guildId?: string) {
  const parsed = parseValue(option, text, guildId);
  return "value" in parsed ? parsed.value : undefined;
}

export function commandPath(command: SlashCommand, options: CommandOptionValue[]) {
  for (let i = command.path.length - 1; i >= 0; i--) {
    const { name, type } = command.path[i];
    options = [{ name, type, options }];
  }
  return options;
}

function parseValue(option: CommandOption, text: string, guildId?: string): ParsedValue {
  if (option.choices?.length) {
    const choice = option.choices.find((c) => (c.name_localized ?? c.name) === text) ??
      option.choices.find((c) => c.name === text) ?? option.choices.find((c) => String(c.value) === text);
    return choice == null ? { error: t("xi5aah") } : { value: choice.value };
  }
  switch (option.type) {
    case 3: {
      const { min_length: minimum, max_length: maximum } = option;
      if ((minimum == null || text.length >= minimum) && (maximum == null || text.length <= maximum)) return { value: text };
      if (minimum != null && minimum === maximum) return { error: t("e+9/SY", { value: minimum }) };
      if (minimum != null && maximum != null) return { error: t("IE1sTh", { minimum, maximum }) };
      return { error: minimum != null ? t("rXAFQD", { minimum }) : t("ycEPx/", { maximum: maximum ?? 0 }) };
    }
    case 4:
    case 10: {
      const n = Number(text);
      if (option.type === 4 && (!/^[+-]?\d+$/.test(text) || !Number.isSafeInteger(n))) return { error: t("d/9Rk4") };
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) || !Number.isFinite(n)) return { error: t("FDyk/V") };
      if (option.min_value != null && n < option.min_value) return { error: t("CyRLmH", { minimum: option.min_value }) };
      if (option.max_value != null && n > option.max_value) return { error: t("VD3Q+S", { maximum: option.max_value }) };
      return { value: n };
    }
    case 5:
      return /^(true|false)$/i.test(text) ? { value: text.toLowerCase() === "true" } : { error: t("ATIx6O") };
    case 6:
    case 7:
    case 8:
    case 9: {
      if (snowflake.test(text)) return { value: text };
      if (guildId != null && text === "@everyone" && (option.type === 8 || option.type === 9)) return { value: guildId };
      const id = option.type === 7 ? channel.exec(text)?.[1] : option.type === 8 ? role.exec(text)?.[1] : user.exec(text)?.[1] ?? (option.type === 9 ? role.exec(text)?.[1] : undefined);
      if (id != null) return { value: id };
      return { error: t(option.type === 6 ? "i2r7j5" : option.type === 7 ? "Q0z2Gx" : option.type === 8 ? "vrRQn0" : "I7imec") };
    }
    default:
      return { error: t("EkDo1i") };
  }
}

export function commandArguments(command: SlashCommand, fields: CommandFields, guildId?: string,
  resolve?: (name: string, label: string) => string | number | undefined): { options: CommandOptionValue[]; files: File[] } | OptionError {
  const options: CommandOptionValue[] = [];
  const files: File[] = [];
  for (const option of command.options) {
    const { name, type } = option;
    const raw = fields.get(name);
    if (raw == null && !option.required) continue;
    if (type === 11 && raw != null && typeof raw !== "string") {
      options.push({ name, type, value: files.length });
      files.push(raw);
      continue;
    }
    const text = typeof raw === "string" ? raw.trim() : "";
    if (!text && command.builtin && !option.required) continue;
    if (!text) return { name, message: t("JZJQL2") };
    const suggested = option.autocomplete ? resolve?.(name, text) : undefined;
    const parsed = suggested == null ? parseValue(option, text, guildId) : { value: suggested };
    if ("error" in parsed) return { name, message: parsed.error };
    options.push({ name, type, value: parsed.value });
  }
  return { options: commandPath(command, options), files };
}
