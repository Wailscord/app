import { create } from "zustand";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { ChannelType, type Channel } from "@/discord/types";
import { getChannel, isArchivedThread, isListedConversation, isPrivateChannel, isSystemDM, isThread } from "@/stores/channel";
import { guildVerification } from "@/stores/guildVerification";
import { can } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { on } from "@/stores/dispatcher";
import { commandTarget, useCommandTargets, type CommandTarget } from "./commandTargets";
import type { SlashCommand } from "./autocomplete/commands";
import { useComposerStore } from "./store";

export interface AppLaunch { target: CommandTarget; app?: DirectoryApplication; voice?: boolean }
const useLaunch = create<AppLaunch | null>(() => null);

export function closeAppLauncher() { useLaunch.setState(null, true); }

on(["READY", "LOGOUT", "CONNECTION_CLOSED"], closeAppLauncher);
useCommandTargets.subscribe((targets) => {
  const active = useLaunch.getState();
  if (active && commandTarget(targets, active.target.channel.id) !== active.target) closeAppLauncher();
});

export function launcherAllowed(channel: Channel) {
  if (isPrivateChannel(channel)) return isListedConversation(channel) && !isSystemDM(channel);
  if (guildVerification(channel.guild_id) || !can(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES, channel)) return false;
  if (!isThread(channel)) return true;
  if (getChannel(channel.parent_id)?.type === ChannelType.GUILD_MEDIA) return false;
  return !isArchivedThread(channel) || !channel.thread_metadata?.locked || can(Permissions.MANAGE_THREADS, channel);
}

export function useAppLauncher(channelId?: string) {
  const target = useCommandTargets((targets) => commandTarget(targets, channelId));
  if (!target) return;
  return (app?: DirectoryApplication, voice = false) => {
    if (commandTarget(useCommandTargets.getState(), channelId) !== target) return;
    if (!app && useLaunch.getState()?.target === target) return closeAppLauncher();
    useComposerStore.getState().closePicker();
    useLaunch.setState({ app, target, voice }, true);
  };
}

export function selectAppCommand(target: CommandTarget, command: SlashCommand) {
  if (useLaunch.getState()?.target !== target || commandTarget(useCommandTargets.getState(), target.channel.id) !== target ||
    (!command.builtin && !command.available?.())) return;
  closeAppLauncher();
  target.select(command);
}

export function useLaunchedApp(channelId: string) {
  return useLaunch((active) => active?.target.channel.id === channelId ? active : null);
}
