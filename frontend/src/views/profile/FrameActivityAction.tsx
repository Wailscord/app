import { useState } from "react";
import { Button, Tooltip } from "@/components/common";
import type { Activity } from "@/discord/types";
import { AppsIcon, DoorEnterIcon } from "@/icons";
import { t } from "@/i18n";
import { useMainActivityStore } from "@/stores/actions/mainActivity";
import { useAccess } from "@/stores/channelAccess";
import { getActivities, usePresenceStore } from "@/stores/presence";
import { isFriend, useRelationshipStore } from "@/stores/relationship";
import { useCurrentUser, useUser } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { frameSurfaces, hostVoiceRoom, joinFrame } from "@/views/activities/frameJoin";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { framePartyOpen } from "./gameJoin";
import { sharedVoice, visiblePeer } from "./partyAccess";

interface Props {
  userId: string;
  applicationId: string;
  activity: Activity;
  surface: "modal" | "popout";
  onClose?: () => void;
  current?: () => boolean;
}

export function FrameActivityAction({ userId, applicationId, activity, surface, onClose, current: valid }: Props) {
  const app = usePublicActivity(applicationId), me = useCurrentUser(), host = useUser(userId);
  const joined = useMainActivityStore((s) => s.ready && s.launch?.applicationId === applicationId);
  const [busy, setBusy] = useState(false);
  const surfaces = app && frameSurfaces(app);
  const opens = !!surfaces && (surfaces.main || surfaces.room);
  const party = () => !!app && (opens || !!surfaces?.voice && !!hostVoiceRoom(app, userId)) &&
    framePartyOpen(activity, { friend: isFriend(userId), sharedVoice: sharedVoice(userId) });
  useRelationshipStore(party);
  useVoiceStateStore(party);
  useLiveVoice(party);
  const joinable = useAccess(party);
  const current = () => valid?.() !== false && visiblePeer(userId) && getActivities(userId).includes(activity);
  const visible = usePresenceStore(current);
  if (!app || !me || !host || me.id === userId || host.bot || host.system || !visible || !joinable && !opens) return null;
  const label = t(!joinable ? "RscU7I" : joined ? "DPfdsq" : "VJlc0S");
  const button = <Button icon={joinable ? DoorEnterIcon : AppsIcon} variant={surface === "modal" ? "secondary" : "brand"} size="small"
    fullWidth={surface === "popout"} submitting={busy} disabled={joinable && joined} onClick={async (event) => {
      event.stopPropagation();
      if (busy || !current() || joinable && !party()) return;
      setBusy(true);
      try { await joinFrame({ app, userId, activity, party: joinable, current }); }
      finally { setBusy(false); }
      onClose?.();
    }}>{label}</Button>;
  return joinable && joined ? <Tooltip text={t("TYSymS")}><span>{button}</span></Tooltip> : button;
}
