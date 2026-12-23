import { create } from "zustand";
import type { Channel } from "@/discord/types";
import { getDraft, setDraft } from "@/stores/local";
import { getSelectedChannelId } from "@/stores/selected";
import type { SlashCommand } from "./autocomplete/commands";

export interface CommandTarget {
  channel: Channel;
  mentions: boolean;
  select(command: SlashCommand): void;
}

export const useCommandTargets = create<CommandTarget[]>(() => []);

export function registerCommandTarget(target: CommandTarget) {
  useCommandTargets.setState((targets) => [...targets, target], true);
  return () => useCommandTargets.setState((targets) => targets.filter((entry) => entry !== target), true);
}

export function commandTarget(targets: CommandTarget[], channelId?: string) {
  return targets.findLast((entry) => entry.channel.id === channelId);
}

export function selectMention(target: CommandTarget, command: SlashCommand, draft: string, source: "mention" | "profile" = "mention") {
  const { id } = target.channel;
  if (source === "profile" ? getSelectedChannelId() !== id : !target.mentions) return;
  if (commandTarget(useCommandTargets.getState(), id) !== target || !command.available?.() || getDraft(id) !== draft) return;
  if (draft) setDraft(id, "");
  target.select(command);
}
