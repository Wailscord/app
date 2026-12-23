import { useLayoutEffect, useRef, useState } from "react";
import { Button, Modal, Text } from "@/components/common";
import type { Activity, Channel, VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { CircleQuestionIcon } from "@/icons";
import { useVoiceStateStore, getVoiceState } from "@/stores/voiceState";
import { getChannel } from "@/stores/channel";
import { useQuestStore } from "@/stores/quests";
import { getCurrentUserId } from "@/stores/user";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { watchMemberStream } from "@/markdown/voiceInvite";
import { navigate } from "@/router";
import { questEnded, questThemedAsset, type Quest } from "./data";
import { openDisclosure, openQuestModal } from "./dialogs";
import { memberQuest } from "./match";
import { QuestRewardTile, useQuestTheme } from "./QuestParts";
import { actionLabel } from "./QuestCTA";
import { openReward } from "./rewards";
import { Feature, QuestContent, hasFeature, isActivityQuest } from "./state";
import "./questSurfaces.css";

export function useMemberQuest(activities: readonly Activity[]): Quest | null {
  const { quests, eligible } = useQuestStore();
  return memberQuest(quests.values(), eligible, activities);
}

interface Stream { channel: Channel; state: VoiceState }
function useMemberStream(guildId: string, userId: string): Stream | undefined {
  useVoiceStateStore((state) => state.v);
  const state = getVoiceState(guildId, userId), channel = state?.self_stream && state.channel_id ? getChannel(state.channel_id) : undefined;
  return state && channel && voiceJoinRequest(channel.id) ? { channel, state } : undefined;
}

function WatchDialog({ name: username, stream, onClose }: { name: string; stream: Stream; onClose: () => void }) {
  const connected = useLiveVoice((state) => !!state.call);
  return <Modal size="small" title={t("RNAFdw", { username })} onClose={onClose}
    subtitle={connected ? `${t("0P8VTO", { username })} ${t("dFPOQw")}` : t("0P8VTO", { username })} footer={<>
      <Button variant="secondary" onClick={onClose}>{t("ETE/oC")}</Button>
      <Button onClick={() => { onClose(); watchMemberStream(stream.channel, stream.state); }}>{t("7Xq/nV")}</Button>
    </>} />;
}

interface Props { quest: Quest; guildId: string; userId: string; name: string }
function memberAction(quest: Quest, stream: Stream | undefined, name: string) {
  const show = () => navigate(`/quest-home#${quest.id}`), status = quest.user_status;
  const enrolled = status?.enrolled_at, completed = status?.completed_at, claimed = status?.claimed_at;
  if (completed && !claimed) return { heading: t("gHerLS"), label: t("cfY4PE"), reward: true, act: () => openReward(quest, QuestContent.MembersList) };
  if (enrolled && !claimed) return { heading: t("uH2sf2"), label: t("VN1Ajl"), reward: true, act: show };
  if (stream) return { heading: t("Bz6SkH"), label: t("BXFP30"), reward: false, act: () => openQuestModal((close) => <WatchDialog name={name} stream={stream} onClose={close} />) };
  const label = isActivityQuest(quest) ? actionLabel(quest, 0, false, false) : t("BSXPZ+");
  return { heading: isActivityQuest(quest) && !hasFeature(quest, Feature.CloudGaming) ? label : t("Bz6SkH"), label, reward: false, act: show };
}

export function MemberQuest({ quest, guildId, userId, name }: Props) {
  const stream = useMemberStream(guildId, userId), blocked = useQuestStore((state) => state.enrollmentBlockedUntil != null);
  const [closed, setClosed] = useState(false), [above, setAbove] = useState(false), card = useRef<HTMLDivElement>(null), theme = useQuestTheme();
  const hidden = closed || blocked || questEnded(quest) || userId === getCurrentUserId() || !!quest.user_status?.claimed_at && !stream;
  useLayoutEffect(() => {
    const bottom = card.current?.closest(".ml-members")?.getBoundingClientRect().bottom;
    if (card.current && bottom && card.current.getBoundingClientRect().bottom > bottom) setAbove(true);
  }, []);
  if (hidden) return null;
  const { heading, label, reward, act } = memberAction(quest, stream, name), { game_title: gameTitle, game_publisher: gamePublisher } = quest.config.messages;
  return <div ref={card} className="quest-member" data-above={above || undefined} role="group" aria-label={heading} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
    <div>
      <div><Text variant="heading-xs/semibold">{heading}</Text>
        <button className="wc-focus-ring" onClick={() => { setClosed(true); openDisclosure(quest, QuestContent.MembersList); }}>
          <Text tag="span" variant="body-xs/medium" color="text-muted">{t("Lm8/mH", { gamePublisher })}</Text><CircleQuestionIcon size="custom" width={11} height={11} aria-hidden />
        </button></div>
      <div className="quest-member-art">{reward ? <QuestRewardTile quest={quest} size={38} />
        : <img src={questThemedAsset(quest.id, quest.config.assets, "game_tile", theme)} alt={t("IskzPg", { gameTitle, gamePublisher })} />}</div>
    </div>
    <Button variant="secondary" fullWidth onClick={() => { setClosed(true); act(); }}>{label}</Button>
  </div>;
}
