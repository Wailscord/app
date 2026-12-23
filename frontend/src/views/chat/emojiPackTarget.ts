import { useLayoutEffect, useMemo } from "react";
import { create } from "zustand";
import { getChannel, isMessageRequest } from "@/stores/channel";
import { isLurkingGuild, useGuildStore } from "@/stores/guild";
import { packExperiment, packsEnabled } from "@/stores/emojiPacks";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { getRolePreview, useRolePreview } from "@/stores/rolePreview";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { useComposerStore } from "@/views/composer/store";
import type { ExpressionView } from "@/views/expression";


export interface EmojiPackScope {
  channelId: string;
  guildId?: string | null;
  account: string;
  authSession: object | null;
  generation: number;
}

export function useEmojiPackScope(channelId: string, guildId?: string | null): EmojiPackScope | null {
  const account = useUserStore((s) => s.currentUserId);
  const authSession = useUserStore((s) => s.authSession);
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  const preview = useRolePreview(guildId);
  const lurking = useGuildStore(() => isLurkingGuild(guildId));
  return useMemo(() => account && generation != null && !preview && !lurking
    ? { channelId, guildId, account, authSession, generation } : null,
  [channelId, guildId, account, authSession, generation, preview, lurking]);
}

export function currentEmojiPackScope(scope: EmojiPackScope) {
  const user = useUserStore.getState();
  const gateway = useLurkingStore.getState();
  const channel = getChannel(scope.channelId);
  return channel != null && channel.guild_id === scope.guildId && !isMessageRequest(channel) &&
    user.currentUserId === scope.account && user.authSession === scope.authSession &&
    gateway.connected && gateway.generation === scope.generation && !getRolePreview(scope.guildId) &&
    !isLurkingGuild(scope.guildId);
}

const useTargets = create<EmojiPackScope[]>(() => []);
export interface ChatPicker {
  channelId: string;
  view: ExpressionView;
  initialPackId?: string | null;
}

export function useChatPicker(channelId: string, guildId: string | null | undefined, writable: boolean): ChatPicker | null {
  const scope = useEmojiPackScope(channelId, guildId);
  useLayoutEffect(() => {
    if (!scope || !writable) return;
    useTargets.setState((targets) => [...targets, scope], true);
    return () => {
      useTargets.setState((targets) => targets.filter((entry) => entry !== scope), true);
      const picker: ChatPicker | null = useComposerStore.getState().picker;
      if (picker?.channelId === channelId && picker.initialPackId !== undefined) useComposerStore.setState({ picker: null });
    };
  }, [scope, writable, channelId]);
  return useComposerStore((s) => s.picker?.channelId === channelId ? s.picker : null);
}

export function useHasStickerPackTarget(channelId: string) {
  return useTargets((targets) => targets.some((scope) => scope.channelId === channelId));
}

export function useHasEmojiPackTarget(channelId: string) {
  const available = useHasStickerPackTarget(channelId);
  return useExperimentBucket(packExperiment) === 1 && available;
}

export function openStickerPack(channelId: string, packId: string) {
  if (snowflake(packId)) openPack(channelId, "sticker", packId);
}

export function openEmojiPacks(channelId: string, packId?: string) {
  if (!packsEnabled() || (packId !== undefined && (!snowflake(packId) || getCurrentUser()?.premium_type !== 2))) return;
  openPack(channelId, "emoji", packId ?? null);
}

function openPack(channelId: string, view: "emoji" | "sticker", initialPackId: string | null) {
  const target = useTargets.getState().findLast((scope) => scope.channelId === channelId);
  if (!target || !currentEmojiPackScope(target)) return;
  const picker: ChatPicker = { channelId, view, initialPackId };
  useComposerStore.setState({ picker });
}
