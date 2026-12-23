import { ConfirmModal } from "@/components/common";
import { gameIsRestricted } from "@/discord/games";
import type { Activity, Message } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { AppService } from "@/platform/native";
import { responseInSession } from "@/stores/actions/messages";
import { getPublicActivity } from "@/stores/applications";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { getActivities } from "@/stores/presence";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { getCurrentUser, getUser, useUserStore } from "@/stores/user";
import { userTag } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { openModal } from "@/views/menus/shared";
import { desktopJoinable } from "@/views/profile/gameJoin";
import { useNativeGameTarget } from "./CloudPlay";

export function useGameJoin(activity: Activity | undefined, userId: string, current: () => boolean, onClose?: () => void, invite?: Message) {
  const id = activity?.application_id;
  const session = useEmbeddedActivitiesStore((s) => s.sessionId);
  const epoch = useEmbeddedActivitiesStore((s) => s.epoch);
  const owner = useUserStore((s) => s.authSession);
  const destination = useNativeGameTarget("join", activity && desktopJoinable(activity) && snowflake(id) ? id : undefined);
  if (!destination || !session || !owner || !activity || !id || typeof activity.session_id !== "string" || !activity.session_id) return;
  const app = getPublicActivity(id), host = getUser(userId), me = getCurrentUser();
  if (!app || app.embedded_surfaces?.length || !me || me.id === userId || !host || host.bot || host.system) return;
  const target = { applicationId: id, userId, activitySessionId: activity.session_id, partyId: activity.party?.id ?? "" };
  const call = useLiveVoice.getState().call;
  const channelId = invite?.channel_id ?? (call?.phase === "connected" ? call.channelId : undefined);
  const active = () => {
    const live = useEmbeddedActivitiesStore.getState();
    return live.accountId === me.id && live.epoch === epoch && live.sessionId === session && useUserStore.getState().authSession === owner;
  };
  const allowed = () => active() && current() && getPublicActivity(id) === app && getUser(userId)?.username === host.username &&
    !isBlockedOrIgnored(userId) && getActivities(userId).includes(activity) && !gameIsRestricted(app, getCurrentUser()?.nsfw_allowed === true);
  return () => {
    if (!allowed()) return;
    let settled = false;
    const confirm = async () => {
      if (settled) return;
      settled = true;
      try {
        if (!allowed()) throw new Error("Invitation changed");
        await responseInSession(AppService.joinGame(me.id, session, { target, destination, channelId, messageId: invite?.id }));
        if (active()) onClose?.();
      } catch {
        if (active()) showToast("Could not join this party.", { kind: "error" });
      }
    };
    openModal((close) => <ConfirmModal title={`Join ${app.name}?`} confirmText={t("VJlc0S")}
      onClose={() => { settled = true; close(); }} onConfirm={confirm}>
      Send <strong><bdi>@{userTag(host)}</bdi></strong>’s party invitation to your connected copy of <strong><bdi>{app.name}</bdi></strong>?
    </ConfirmModal>);
  };
}
