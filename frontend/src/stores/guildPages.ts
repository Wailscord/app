import type { Member } from "@/discord/types";
import type { CommunitySection } from "@/markdown/guildLinks";
import { snowflake } from "@/utils/snowflake";
import { canViewGuildContent } from "./channelAccess";
import { getGuildChannels } from "./channel";
import { getGuild, isJoinedGuild } from "./guild";
import { getMember } from "./member";
import { getRolePreview } from "./rolePreview";
import { getCurrentUserId } from "./user";
import { supportsChannelOptIn } from "./userGuildSettings";

export function canUseMemberPages(guildId: string): boolean {
  const account = getCurrentUserId();
  return !!account && snowflake(guildId) && isJoinedGuild(guildId) && canViewGuildContent(guildId) &&
    !getRolePreview(guildId) && !getMember(guildId, account)?.pending;
}

export const guideEnd = (member: Member | undefined) => Date.parse(member?.joined_at ?? "") + 7 * 86_400_000;

export function isGuideNewcomer(member: Member | undefined, now = Date.now()) {
  return !((member?.flags ?? 0) & (1 << 6)) && now < guideEnd(member);
}

export function canViewCommunity(guildId: string, page: CommunitySection) {
  const preview = getRolePreview(guildId);
  if (preview) return page === "@home" && preview.userId === getCurrentUserId() && !!preview.newcomer?.guide &&
    isJoinedGuild(guildId) && canViewGuildContent(guildId) && !getMember(guildId, preview.userId)?.pending &&
    !!getGuild(guildId)?.features.includes("COMMUNITY");
  if (!canUseMemberPages(guildId)) return false;
  if (page !== "@home") return supportsChannelOptIn(guildId);
  const features = getGuild(guildId)?.features;
  return !!features?.includes("COMMUNITY") && features.includes("GUILD_ONBOARDING") && features.includes("GUILD_SERVER_GUIDE") &&
    (isGuideNewcomer(getMember(guildId, getCurrentUserId())) || getGuildChannels(guildId).some((channel) => (channel.flags ?? 0) & 128));
}
