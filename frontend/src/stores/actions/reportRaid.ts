import type { MessageKey } from "@/i18n";
import { getGuild } from "../guild";
import { canManageIncident } from "./guildIncidents";
import { privatePanelSession } from "./privatePanelSession";

export const raidBehaviors = [
  { value: "MESSAGE_SPAM", label: "fwloj2" },
  { value: "DM_SPAM", label: "9CYNmS" },
  { value: "MENTION_SPAM", label: "hR/IdO" },
  { value: "SUSPICIOUS_USERS", label: "lKXu+n" },
  { value: "SETTINGS_SPAM", label: "ETFVFw" },
] as const satisfies readonly { value: string; label: MessageKey }[];
export type RaidBehavior = typeof raidBehaviors[number]["value"];

export function reviewRaidReport(guildId: string) {
  const session = privatePanelSession(() => canManageIncident(guildId));
  return async () => {
    session.assertCurrent();
    const guild = getGuild(guildId);
    if (!(guild?.safety_alerts_channel_id ?? guild?.public_updates_channel_id)) return;
    await session.request("POST", `/guilds/${guildId}/auto-moderation/report-raid`);
  };
}
