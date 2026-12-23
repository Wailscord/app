import { useLayoutEffect, useState } from "react";
import { Avatar, Button, Modal, Text } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import type { MainActivityApplication, MainActivityPrompt, MainActivityRoom } from "@/discord/mainActivity";
import { t } from "@/i18n";
import { useAccess } from "@/stores/channelAccess";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useRelationshipStore } from "@/stores/relationship";
import { useVoiceStateStore } from "@/stores/voiceState";
import { userAvatarURL } from "@/utils/cdn";
import { userTag } from "@/utils/names";
import { hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { friendInviteReview } from "./activityInvite";

interface Props {
  app: MainActivityApplication;
  room: MainActivityRoom;
  prompt: Extract<MainActivityPrompt, { type: "friendInvite" }>;
  answering: boolean;
  check(): void;
  decide(approved: boolean): void;
}

function privateMode() {
  const settings = useStreamerMode.getState();
  return hidePersonalInformation(settings) || hideInstantInvites(settings);
}

export function MainActivityFriendInvite({ app, room, prompt, answering, check, decide }: Props) {
  const open = useModalOpen();
  const [review] = useState(() => open || document.hidden ? undefined : friendInviteReview(app, room, prompt.userId));
  const current = () => !!review && review.current();
  useRelationshipStore(current);
  useEmbeddedActivitiesStore(current);
  useVoiceStateStore(current);
  const valid = useAccess(current);
  const hidden = useStreamerMode(privateMode);
  useLayoutEffect(() => {
    if (!answering && (!valid || hidden)) decide(false);
  }, [answering, valid, hidden, decide]);
  if (!review || !valid || hidden) return null;

  function confirm() {
    if (answering) return;
    try { check(); }
    catch { decide(false); return; }
    decide(!document.hidden && !privateMode() && current());
  }
  const { user, source, group } = review;
  return <Modal title={t("2tN7ih", { name: app.name })} size="small" dismissable={!answering} onClose={() => decide(false)}
    subtitle={<>{t("qSHshq")}: {app.id}</>} footer={<>
      <Button variant="secondary" disabled={answering} onClick={() => decide(false)}>{t("ETE/oC")}</Button>
      <Button submitting={answering} onClick={confirm}>{t("BcAABv")}</Button>
    </>}>
    <div className="activityInviteReview">
      <Text variant="body-sm/medium">{t("x3JFq4")}</Text>
      <div className="activityInviteRow">
        <Avatar size={32} src={userAvatarURL(user, false, 64)} />
        <div className="activityInviteDestination">
          <Text variant="body-md/semibold"><bdi>@{userTag(user)}</bdi></Text>
          <Text variant="body-sm/normal" color="text-subtle">{user.id}</Text>
        </div>
      </div>
      <Text>This sends a direct message with a link to <bdi>{source}</bdi> ({room.channelId}).
        {group ? " Anyone with the link may be able to join this group DM." : " Anyone with the link may be able to join this server."}</Text>
      {prompt.message && <>
        <Text variant="body-sm/medium">Message from <bdi>{app.name}</bdi> before the invite link:</Text>
        <Text className="activitySharePreview scroller-thin" variant="body-sm/normal" dir="auto">{prompt.message}</Text>
      </>}
    </div>
  </Modal>;
}
