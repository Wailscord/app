import type { Channel, Guild, Message } from "@/discord/types";
import { getGuild } from "../guild";
import { getChannel } from "../channel";
import { getCurrentUserId } from "../user";
import { defineStore, readJSON, writeJSON } from "../core";
import { on } from "../dispatcher";
import { api } from "./messages";

export function modReportChannel(guild: Guild | undefined) {
  const settings = guild?.moderator_reporting;
  return settings?.moderator_reporting_enabled ? settings.moderator_report_channel_id ?? null : null;
}

export function canFlagMessage({ author, channel_id }: Pick<Message, "author" | "channel_id">) {
  return author.id !== getCurrentUserId() && author.system !== true && modReportChannel(getGuild(getChannel(channel_id)?.guild_id)) != null;
}

export const resolveFlag = (postId: Channel["id"]) => api<unknown>("POST", `/mod-report/${postId}/close`, {});

export const reopenFlag = (postId: Channel["id"]) => api<unknown>("PUT", `/mod-report/${postId}/reopen`);

const key = () => `wailscord-flagged-messages:${getCurrentUserId()}`;
const useFlaggedMessages = defineStore<{ v: number; ids: string[] | null }>(() => ({ v: 0, ids: null }));
on(["READY", "LOGOUT"], () => useFlaggedMessages.setState({ ids: null }));

function flagged() {
  const { ids } = useFlaggedMessages.getState();
  if (ids) return ids;
  const stored = readJSON<unknown>(key(), []);
  return Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : [];
}

export const useFlagged = (messageId: string) => useFlaggedMessages(() => flagged().includes(messageId));

export function rememberFlag(messageId: string) {
  const ids = [...flagged().filter((id) => id !== messageId), messageId].slice(-1000);
  writeJSON(key(), ids);
  useFlaggedMessages.setState({ ids });
}
