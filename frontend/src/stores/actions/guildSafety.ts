import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getChannel } from "../channel";
import { canViewGuildContent, channelBarrier } from "../channelAccess";
import { emit } from "../dispatcher";
import { getGuild, isJoinedGuild } from "../guild";
import { getMember } from "../member";
import { can } from "../permission";
import { getRolePreview } from "../rolePreview";
import { getCurrentUserId } from "../user";
import { alertsChannel, communityRaidOptOut, memberListFeature, raidOptIn, reportingPilot } from "./guildSafetyPolicy";
import { privatePanelSession } from "./privatePanelSession";
import { PRUNE_RESTRICTION } from "./prunePolicy";

type Setting = "verification_level" | "explicit_content_filter";
export type SafetyChange =
  | { field: Setting; value: number }
  | { field: "safety_alerts_channel_id"; value: string }
  | { field: "moderator_reporting_enabled" | "raidAlerts" | "memberList" | "prune"; value: boolean };

export function canSendAlerts(id: string, channel: Channel | undefined): channel is Channel {
  return channel?.guild_id === id && channel.type === ChannelType.GUILD_TEXT && !channelBarrier(channel, id) &&
    can(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES, channel);
}

function check(condition: boolean) {
  if (!condition) throw new DOMException("Server settings changed", "AbortError");
}

export async function saveSafetySetting(guild: Guild, change: SafetyChange, mounted: () => boolean) {
  const { id } = guild;
  const community = guild.features.includes("COMMUNITY");
  function live() {
    const current = getGuild(id);
    if (!current) throw new DOMException("Server unavailable", "AbortError");
    return current;
  }
  const session = privatePanelSession(() => {
    const current = getGuild(id);
    return mounted() && !!current && snowflake(id) && isJoinedGuild(id) && canViewGuildContent(id) &&
      !getRolePreview(id) && !!getMember(id, getCurrentUserId()) && can(Permissions.MANAGE_GUILD, current) &&
      community === current.features.includes("COMMUNITY") && (change.field !== "prune" || current.owner_id === getCurrentUserId()) &&
      (change.field !== "moderator_reporting_enabled" || current.features.includes(reportingPilot));
  });
  session.assertCurrent();
  const { field, value } = change;
  const path = `/guilds/${id}`;
  if (field === "raidAlerts" || field === "memberList" || field === "prune") {
    const feature = field === "prune" ? PRUNE_RESTRICTION : field === "memberList" ? memberListFeature
      : community ? communityRaidOptOut : raidOptIn;
    check(field !== "memberList" || !community);
    const add = feature === communityRaidOptOut ? !value : value;
    if (guild.features.includes(feature) === add) return;
    const features = add ? [...guild.features, feature] : guild.features.filter((f) => f !== feature);
    const saved = await session.request<Guild>("PATCH", path, { features }, undefined, () => {
      const current = live();
      check(current.features === guild.features);
      if (field === "raidAlerts" && value) check(alertsChannel(guild) !== null && alertsChannel(current) === alertsChannel(guild));
    });
    session.assertCurrent();
    if (saved?.id !== id || !Array.isArray(saved.features) || saved.features.includes(feature) !== add) {
      throw new Error("Unexpected safety features");
    }
    if (getGuild(id)?.features === guild.features) emit("GUILD_UPDATE", { id, features: saved.features });
    return;
  }
  if (field === "verification_level" && (!Number.isInteger(value) || value < (community ? 1 : 0) || value > 4)) {
    throw new Error(t("UBDONn"));
  }
  if (field === "explicit_content_filter" && (!Number.isInteger(value) || value < (community ? 2 : 0) || value > 2)) {
    throw new Error(t("COu4bk"));
  }
  const read = (g: Guild) => field === "moderator_reporting_enabled" ? g.moderator_reporting?.moderator_reporting_enabled : g[field];
  if (read(guild) === value) return;
  const saved = await session.request<Guild>("PATCH", path, { [field]: value }, undefined, () => {
    const current = live();
    check(read(current) === read(guild));
    if (field === "safety_alerts_channel_id") {
      check(alertsChannel(current) === alertsChannel(guild) && snowflake(value) && canSendAlerts(id, getChannel(value)));
    }
  });
  session.assertCurrent();
  if (saved?.id !== id || read(saved) !== value) throw new Error("Unexpected safety setting");
  const current = live();
  if (read(current) !== read(guild)) return;
  if (field === "moderator_reporting_enabled") {
    emit("GUILD_UPDATE", { id, moderator_reporting: { ...current.moderator_reporting, moderator_reporting_enabled: value } });
  } else {
    emit("GUILD_UPDATE", { id, [field]: value });
  }
}
