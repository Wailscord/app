import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { compareIds, snowflake, timestampFromId } from "@/utils/snowflake";
import { getChannel, getPrivateChannels, isListedConversation } from "../channel";
import { useReadStateStore } from "../readState";
import { DiscordAPIError } from "./messages";
import { privatePanelSession } from "./privatePanelSession";

export const GROUP_LEAVE_LIMIT = 1000;

export interface InactiveGroup {
  channel: Channel;
  lastActivity: number;
}

function activity(channel: Channel) {
  const read = useReadStateStore.getState().states.get(channel.id)?.lastMessageId;
  const last = channel.last_message_id;
  if (read != null && !snowflake(read) || last != null && !snowflake(last)) return NaN;
  return timestampFromId(read && compareIds(read, last) > 0 ? read : last ?? channel.id);
}

export function currentGroup(row: InactiveGroup) {
  return getChannel(row.channel.id) === row.channel && activity(row.channel) === row.lastActivity;
}

export function reviewInactiveGroups(mounted: () => boolean, now = Date.now()) {
  const session = privatePanelSession(mounted);
  session.assertCurrent();
  const cutoff = new Date(now);
  const before = cutoff.setDate(cutoff.getDate() - 180);
  const candidates: InactiveGroup[] = [];
  for (const channel of getPrivateChannels()) {
    if (channel.type !== ChannelType.GROUP_DM || channel.guild_id != null || !isListedConversation(channel) || !snowflake(channel.id)) continue;
    const lastActivity = activity(channel);
    if (lastActivity < before) candidates.push({ channel, lastActivity });
  }
  candidates.sort((a, b) => a.lastActivity - b.lastActivity);
  if (candidates.length > 5000) candidates.length = 5000;
  let busy = false;
  return {
    candidates,
    async leave(selected: ReadonlySet<string>) {
      session.assertCurrent();
      if (busy || !selected.size || selected.size > GROUP_LEAVE_LIMIT) throw new RangeError("Invalid group selection");
      const rows = candidates.filter(row => selected.has(row.channel.id));
      const ids = rows.map(row => row.channel.id);
      if (ids.length !== selected.size) throw new RangeError("Unreviewed group selection");
      busy = true;
      try {
        await session.request("POST", "/users/@me/channels/bulk-leave", { channel_ids: ids }, undefined, () => {
          if (!rows.every(currentGroup)) throw new Error("Group activity changed");
        });
      } catch (error) {
        busy = false;
        throw error;
      }
    },
  };
}

export function groupLeaveFailure(error: unknown) {
  if (error instanceof DiscordAPIError) {
    if (error.status === 409) return t("ojlzko");
    if (error.status === 429) {
      const retry = error.body.retry_after;
      return retry != null && Number.isFinite(retry) && retry > 0 ? t("SHTZTm", { seconds: Math.ceil(retry) }) : t("f5Xg0V");
    }
  }
  return t("+HM0x2");
}
