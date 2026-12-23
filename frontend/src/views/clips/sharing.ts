import type { Channel } from "@/discord/types";
import { can, getChannel, getCurrentUser, getGuild, isPrivateChannel } from "@/stores";
import { sendClipMessage } from "@/stores/actions/messages";
import { Permissions } from "@/utils/permissions";
import { createNonce } from "@/utils/snowflake";
import { planCardShare } from "@/views/chat/message/cardDelivery";
import type { Destination } from "@/views/chat/message/forwarding";
import { fileSelectionError, fileLimitMB, MAX_FILES } from "@/views/forum/files";
import { clipName } from "./browse";
import { currentClips, markClipsPosted, type ClipSession, type LocalClip } from "./library";

export function acceptsClips(channel: Channel | undefined, clips: readonly LocalClip[]) {
  if (channel && !isPrivateChannel(channel) && !can(Permissions.ATTACH_FILES, channel)) return false;
  return !fileSelectionError(clips, 0, fileLimitMB(getCurrentUser()?.premium_type, getGuild(channel?.guild_id)));
}

export function planClipShare(owner: ClipSession, clips: readonly LocalClip[], rows: Destination[], comment: string, signal: AbortSignal) {
  if (clips.length > MAX_FILES || new Set(clips.map(clip => clip.id)).size !== clips.length ||
    rows.some(row => !acceptsClips(row.channel, clips))) return;
  const active = () => !signal.aborted && currentClips(owner, clips);
  if (!active()) return;
  const files = clips.map(clip => ({ id: clip.id, title: clipName(clip), revision: clip.revision ?? 0 }));
  const captions = new Map<string, string>();
  return planCardShare(rows, comment, active, async (channel, content, nonce, current) => {
    const audience = { type: channel.type, guildId: channel.guild_id,
      recipientIds: channel.recipient_ids?.slice() ?? channel.recipients?.map(user => user.id) };
    const valid = () => current() && acceptsClips(getChannel(channel.id), clips);
    if (!valid()) return false;
    let caption = captions.get(nonce);
    if (!caption) {
      if (!await sendClipMessage(channel.id, nonce, owner.session, audience, files, valid, signal)) return false;
      markClipsPosted(owner.account, files.map(({ id }) => id));
      if (!content.trim()) return true;
      caption = createNonce();
      captions.set(nonce, caption);
    }
    return valid() && sendClipMessage(channel.id, caption, owner.session, audience, content, valid, signal);
  });
}
