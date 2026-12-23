import { api } from "./actions/messages";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getGuild } from "./guild";
import { can } from "./permission";
import { Permissions } from "@/utils/permissions";

interface MentionRaid { guild_id: string; decision_id: string; suspicious_mention_activity_until?: string | null }

export const useMentionRaids = defineStore(() => ({ v: 0, guilds: new Set<string>() }));

export function dismissMentionRaid(guildId: string) {
  if (useMentionRaids.getState().guilds.delete(guildId)) touch(useMentionRaids);
}

export async function clearMentionRaid(guildId: string) {
  if (!can(Permissions.MANAGE_GUILD, getGuild(guildId))) return;
  await api("POST", `/guilds/${guildId}/auto-moderation/clear-mention-raid`);
  dismissMentionRaid(guildId);
}

on<MentionRaid>("AUTO_MODERATION_MENTION_RAID_DETECTION", ({ guild_id, suspicious_mention_activity_until }) => {
  if (!suspicious_mention_activity_until) return dismissMentionRaid(guild_id);
  useMentionRaids.getState().guilds.add(guild_id);
  touch(useMentionRaids);
});
on("READY", () => useMentionRaids.setState({ guilds: new Set() }));
