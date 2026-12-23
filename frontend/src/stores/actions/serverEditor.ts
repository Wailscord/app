import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { canViewGuildContent } from "../channelAccess";
import { getGuild, isJoinedGuild } from "../guild";
import { useLurkingStore } from "../lurking";
import { getMember } from "../member";
import { can } from "../permission";
import { getRolePreview } from "../rolePreview";
import { useUserStore } from "../user";

export function canEditServerProfile(guildId: string): boolean {
  const { currentUserId, authSession } = useUserStore.getState();
  const guild = getGuild(guildId);
  return !!guild && !!authSession && useLurkingStore.getState().connected && snowflake(guildId) &&
    isJoinedGuild(guildId) && canViewGuildContent(guildId) && !getRolePreview(guildId) &&
    !!getMember(guildId, currentUserId) && can(Permissions.MANAGE_GUILD, guild);
}
