import { useEffect } from "react";
import { ChannelType, type Channel } from "@/discord/types";
import { tx } from "@/i18n";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { useAccess } from "@/stores/channelAccess";
import { defineStore, readJSON, writeJSON } from "@/stores/core";
import { useActivities } from "@/stores/presence";
import { useCurrentUser } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { getEffectiveTheme } from "@/views/settings/prefs";
import { canInviteToGame } from "@/views/activities/activityInvite";

const key = "ActivityInviteEducationExperimentStore";
const JOIN = 1 << 1, EMBEDDED = 1 << 17;
const useDismissed = defineStore(() => ({ v: 0, apps: readJSON<Record<string, true>>(key, {}) }));

function dismiss(id: string) {
  const apps = { ...useDismissed.getState().apps, [id]: true as const };
  useDismissed.setState({ apps });
  writeJSON(key, apps);
}

export function GameInviteTip({ channel }: { channel: Channel }) {
  const me = useCurrentUser()?.id ?? "";
  const activity = useActivities(me).find((item) => item.application_id);
  const id = activity && ((activity.flags ?? 0) & JOIN) !== 0 ? activity.application_id : undefined;
  const app = useApplications(() => id ? getApplication(id) : undefined);
  const hidden = useDismissed((state) => !id || state.apps[id] === true);
  const allowed = useAccess(() => canInviteToGame(channel, me));
  const recipient = channel.type === ChannelType.DM ? channel.recipient_ids?.[0] : undefined;
  const together = useActivities(recipient ?? "").some((item) => item.party?.id != null && item.party.id === activity?.party?.id);
  useEffect(() => { if (id && !hidden) void loadApplication(id).catch(() => { }); }, [id, hidden]);
  if (!activity || !id || hidden || !app || ((app.flags ?? 0) & EMBEDDED) !== 0 || !allowed || together) return null;
  return <div className="typing typingBase inTextChannel gameInviteTip">
    <img src={assetURL(getEffectiveTheme() === "light" ? "3b11031474fb64a0.svg" : "6ad5446be34bb27a.svg")} width={12} height={10} alt="" />
    <span>{tx("i/MoCt", { game: activity.name, dismissOnClick: "dismiss",
      $link: (children, index) => <button key={index} type="button" className="anchor anchorUnderlineOnHover" onClick={() => dismiss(id)}>{children}</button> })}</span>
  </div>;
}
