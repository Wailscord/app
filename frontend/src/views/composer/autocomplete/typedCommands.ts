import { useMemo } from "react";
import type { Channel } from "@/discord/types";
import type { TypedCommand } from "@/extensions/api";
import { applyHooks, useHasHook, useHookRevision } from "@/extensions/hooks";
import { installedGroups, launcherIndexes, launcherAccess, useInstalledIndexes, type AppGroup } from "../launcherCommands";
import { builtinCommands } from "./builtins";
import type { SlashCommand } from "./commands";

export interface TypedCommands {
  commands: SlashCommand[];
  chosen?: SlashCommand;
  groups?: ReadonlyMap<string, AppGroup>;
}

export function typedArgument(command: SlashCommand, value: string): string | undefined {
  for (const name of [command.name, command.displayName]) {
    const rest = value.slice(name.length + 1);
    if (value.slice(1, name.length + 1).toLocaleLowerCase() === name.toLocaleLowerCase() && (!rest || /^\s/.test(rest))) return rest.trim();
  }
}

const describe = ({ root, name, options }: SlashCommand): TypedCommand => ({
  id: root.id, applicationId: root.application_id, name, options: options.map((option) => ({ name: option.name, type: option.type, required: option.required === true })),
});

export function findTypedCommands(channelId: string, value: string, all: readonly SlashCommand[]): TypedCommands | undefined {
  if (!value.startsWith("/")) return;
  const text = value.slice(1).toLocaleLowerCase(), group = `${text.trimEnd()} `;
  const continues = ({ name, displayName }: SlashCommand) => [name, displayName].some((entry) => {
    const lower = entry.toLocaleLowerCase();
    return lower.startsWith(group) || /\s/.test(text) && lower.startsWith(text);
  });
  const named = all.filter((command) => typedArgument(command, value) !== undefined).sort((a, b) => b.name.length - a.name.length);
  const longer = all.filter((command) => !named.includes(command) && continues(command));
  const commands = [...named, ...longer].slice(0, 20);
  if (!commands.length) return;
  if (longer.length) return { commands };
  const matches = named.filter(({ name }) => name.length === named[0].name.length);
  const choice = applyHooks("command.typed", undefined, { channelId, matches: matches.map(describe), argument: typedArgument(named[0], value) ?? "" });
  return { commands, chosen: choice && matches.find(({ root, name }) => root.id === choice.id && name === choice.name) };
}

const everyCommand = (channel: Channel, groups?: ReadonlyMap<string, AppGroup>) =>
  [...builtinCommands(channel, ""), ...[...groups?.values() ?? []].flatMap(({ commands }) => commands)];

export function useTypedCommands(channel: Channel, value: string, apps: boolean): TypedCommands | undefined {
  const typing = useHasHook("command.typed") && /^\/\S+\s/.test(value);
  const revision = useHookRevision();
  const { indexes, access, loading } = useInstalledIndexes(typing && apps ? channel.id : undefined);
  const groups = useMemo(() => indexes && access && installedGroups(indexes, access), [indexes, access]);
  return useMemo(() => {
    const found = typing && !loading ? findTypedCommands(channel.id, value, everyCommand(channel, groups)) : undefined;
    return found && { ...found, groups };
  },
    [channel, value, typing, loading, groups, revision]);
}

const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

export async function loadTypedCommands(channel: Channel, value: string): Promise<TypedCommands | undefined> {
  const load = () => launcherIndexes(channel.id);
  const indexes = launcherAccess(channel.id) && await load().catch((error: unknown) => isAbort(error) ? load() : Promise.reject(error));
  const access = indexes && launcherAccess(channel.id);
  return findTypedCommands(channel.id, value, everyCommand(channel, access && installedGroups(indexes, access)));
}
