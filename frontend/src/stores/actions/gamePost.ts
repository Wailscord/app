import { canOpenGameProfile } from "@/discord/games";
import type { Activity, Channel } from "@/discord/types";
import type { RequestOptions } from "@/platform/types";
import { snowflake } from "@/utils/snowflake";
import { partySize } from "@/views/chat/accessories/gameInvite";
import { desktopJoinable } from "@/views/profile/gameJoin";
import { getApplication, isApplicationRestricted } from "../applications";
import { useEmbeddedActivitiesStore } from "../embeddedActivities";
import { getActivities, getStatus } from "../presence";
import { getCurrentUser } from "../user";
import { setting } from "../userSettings";
import { gameForum } from "./forumCreate";
import { getCachedGame } from "./statusGames";

export interface GamePostParty {
  activity: Activity;
  invite: NonNullable<RequestOptions["gameInvite"]>;
}

export function gamePostParty(channel: Channel): GamePostParty | undefined {
  const user = getCurrentUser(), { accountId, sessionId } = useEmbeddedActivitiesStore.getState();
  const { guild_id: guild, game_id: game } = channel;
  if (!gameForum(channel) || !snowflake(guild) || !snowflake(game) || !user || user.id !== accountId || !sessionId ||
      setting("status", "showCurrentGame") !== true || !["online", "idle", "dnd"].includes(getStatus(user.id))) return;
  const record = getCachedGame(game);
  if (!record || !canOpenGameProfile(record, user.nsfw_allowed === true)) return;
  const activities = getActivities(user.id);
  function candidate(applicationId: string) {
    const activity = activities.find(a => a.application_id === applicationId);
    if (!activity?.name || !desktopJoinable(activity) || !activity.party?.id || !snowflake(applicationId)) return;
    const app = getApplication(applicationId);
    if (app && isApplicationRestricted(app, user?.nsfw_allowed)) return;
    const size = partySize(activity), id = activity.session_id;
    if (!size || size[1] !== 0 && size[0] >= size[1] || id != null && (typeof id !== "string" || !id)) return;
    return { activity, applicationId, activitySessionId: id ?? "", partyId: activity.party.id };
  }
  let selected = candidate(game);
  for (const link of record.linked_applications ?? []) {
    if (selected) break;
    selected = candidate(link.id);
  }
  if (!selected) return;
  const { activity, ...target } = selected;
  return { activity, invite: { ...target, account: user.id, session: sessionId, channel: channel.id, guild, game } };
}

export function reviewedParty(channel: Channel, party: GamePostParty) {
  const live = gamePostParty(channel), target = party.invite;
  return live?.activity === party.activity && live.invite.account === target.account && live.invite.session === target.session &&
    live.invite.channel === target.channel && live.invite.guild === target.guild && live.invite.game === target.game &&
    live.invite.applicationId === target.applicationId && live.invite.partyId === target.partyId &&
    live.invite.activitySessionId === target.activitySessionId;
}
