import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { can, getChannel, getCurrentUser, getGuild, isPrivateChannel } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { isLurkingGuild } from "@/stores/guild";
import { useRelationshipStore } from "@/stores/relationship";
import { useScheduledMessages } from "@/stores/scheduledMessages";
import { Permissions } from "@/utils/permissions";
import { canForwardTo } from "@/views/chat/message/forwarding";
import { clipName } from "@/views/clips/browse";
import { clipSession, currentClips, savedRevision, type ClipSession, type LocalClip } from "@/views/clips/library";
import { fileLimitMB, fileSelectionError } from "@/views/forum/files";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { trayBytes, useComposerStore, type PendingClip, type TrayUpload } from "./store";
import { uploadAudience } from "./fileTransfer";

export type ClipTarget = Pick<PendingClip, "owner" | "channelId" | "audience">;

export function clipTarget(channel: Channel, owner: ClipSession): ClipTarget {
  return { owner, channelId: channel.id, audience: uploadAudience(channel) };
}

export function canStageClips({ owner, channelId, audience }: ClipTarget): boolean {
  const channel = getChannel(channelId);
  if (!owner.nitro || owner.signal.aborted || owner !== clipSession() || hidePersonalInformation(useStreamerMode.getState()) ||
    !channel || audience.type !== channel.type || audience.guildId !== channel.guild_id || !canForwardTo(channel)) return false;
  if (!isPrivateChannel(channel)) return !isLurkingGuild(channel.guild_id) && can(Permissions.ATTACH_FILES | Permissions.SEND_MESSAGES, channel);
  const members = channel.recipient_ids ?? channel.recipients?.map(user => user.id);
  return !!members?.length && members.length === audience.recipientIds?.length && members.every((id, i) => audience.recipientIds?.[i] === id);
}

export function useClipTarget(target?: ClipTarget) {
  const eligible = () => !target || canStageClips(target);
  const access = useAccess(eligible);
  const allowed = useRelationshipStore(eligible);
  const hidden = useStreamerMode(hidePersonalInformation);
  return access && allowed && !hidden;
}

let watched: ClipSession | undefined;
function watch(owner: ClipSession) {
  if (watched === owner) return;
  watched = owner;
  const retire = () => useComposerStore.getState().retireClips(owner);
  const unsubscribe = useStreamerMode.subscribe(state => { if (hidePersonalInformation(state)) retire(); });
  owner.signal.addEventListener("abort", () => {
    watched = undefined;
    unsubscribe();
    retire();
  }, { once: true });
}

export function stageClips(target: ClipTarget, clips: readonly LocalClip[], replace?: PendingClip) {
  const { owner, channelId, audience } = target;
  const store = useComposerStore.getState();
  if (!canStageClips(target) || !currentClips(owner, clips) || useScheduledMessages.getState().creating.has(channelId)) return t("IYKTTc");
  const list = store.uploads[channelId] ?? [];
  const max = fileLimitMB(getCurrentUser()?.premium_type, getGuild(audience.guildId));
  const problem = fileSelectionError(clips, list.length - (replace ? 1 : 0), max, trayBytes(list, replace));
  if (problem) return problem;
  if (replace && (replace.owner !== owner || replace.channelId !== channelId || replace.clip.id !== clips[0].id || !canStageClips(replace))) return t("JmYczQ");
  const ids = new Set(list.flatMap(item => item.clip && item !== replace ? [item.clip.id] : []));
  for (const clip of clips) {
    if (ids.has(clip.id)) return t("AUIsQU");
    ids.add(clip.id);
  }
  const items = clips.map(clip => ({ owner, channelId, audience, clip, id: replace?.id ?? `clip:${clip.id}`,
    filename: clipName(clip), description: "", preview: null, spoiler: replace?.spoiler ?? false }));
  if (!store.stageClips(channelId, items, replace)) return t("AUIsQU");
  watch(owner);
}

export function clipDraftIssue(id: string, uploads: TrayUpload[], owner: ClipSession) {
  for (const item of uploads) {
    if (!item.clip) continue;
    if (item.owner !== owner || item.channelId !== id || !canStageClips(item)) return t("IYKTTc");
    if (!savedRevision(owner, item.clip)) return t("JmYczQ");
  }
  return null;
}
