import { useEffect } from "react";
import { useCurrentUser, useGuild } from "@/stores";
import { isJoinedGuild } from "@/stores/guild";
import { useCanReviewApplications, useInterviewRequest } from "@/stores/actions/applicationReview";
import { loadApplicationGuilds, useScreeningStore } from "@/stores/actions/memberScreening";

export function useInterview(channelId: string) {
  const request = useInterviewRequest(channelId);
  const me = useCurrentUser();
  const canReview = useCanReviewApplications(request?.guild_id ?? "");
  const own = request != null && request.user_id === me?.id;
  return { request: own || canReview ? request : undefined, canDecide: !own && canReview && request?.application_status === "SUBMITTED" };
}

export function useInterviewGuild(guildId: string | undefined) {
  const cached = useGuild(guildId);
  const joined = isJoinedGuild(guildId) ? cached : undefined;
  const applicationGuild = useScreeningStore((s) => guildId && !joined ? s.guilds.get(guildId) : undefined);
  const guild = joined ?? applicationGuild;
  useEffect(() => {
    if (guildId && !guild) void loadApplicationGuilds();
  }, [guildId, guild]);
  return { guild, joined: joined != null };
}
