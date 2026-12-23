import { useState } from "react";
import { Button, Modal, Text, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { CircleCheckIcon, LinkIcon, LockIcon, LockUnlockedIcon } from "@/icons";
import { navigate } from "@/router";
import { enrollQuest, useQuestStore } from "@/stores/quests";
import { useCurrentUser } from "@/stores/user";
import { openAlert } from "@/views/menus/alert";
import { questDefaultTask, questRewardName, type Quest } from "./data";
import { openQuestModal, openSuspendedDialog, useQuest } from "./dialogs";
import { percent } from "./instructions";
import { QuestVideo } from "./QuestVideo";
import { ProgressRing, QuestRewardTile, useNow } from "./QuestParts";
import { openReward } from "./rewards";
import { copyQuestLink, isShareable, openSponsor, sponsorLabel } from "./SplitModal";
import { Reward, hasNitro, hasReward, isExpiredState, questState, type QuestSurface } from "./state";
import "./questVideo.css";

function ClaimButton({ quest, onClose }: { quest: Quest; onClose: () => void }) {
  const status = quest.user_status, claimed = !!status?.claimed_at, done = !!status?.completed_at;
  const suspended = useQuestStore((state) => Date.parse(state.suspendedUntil ?? "")) > useNow(60_000), locked = done && !claimed && suspended;
  const tooltip = done ? undefined : t(isExpiredState(questState(quest)) ? "NJ6Bnm" : "USNO1K");
  function open() {
    if (locked) return openSuspendedDialog();
    onClose();
    if (claimed && hasReward(quest, Reward.Orbs)) navigate("/shop?tab=orbs");
    else openReward(quest);
  }
  const button = <Button variant="secondary" fullWidth disabled={!done} icon={claimed ? undefined : done ? LockUnlockedIcon : LockIcon} className={locked ? "quest-suspended" : undefined} onClick={open}>
    {t(!claimed ? "cfY4PE" : hasReward(quest, Reward.Orbs) ? "WYchde" : "vTgCWx")}</Button>;
  return tooltip ? <Tooltip text={tooltip}><span>{button}</span></Tooltip> : button;
}

function VideoDialog({ quest: initial, onClose }: { quest: Quest; onClose: () => void }) {
  const quest = useQuest(initial), task = questDefaultTask(quest), nitro = hasNitro(useCurrentUser());
  const [watched, setWatched] = useState(0), status = quest.user_status, expired = isExpiredState(questState(quest));
  const ratio = status?.completed_at ? 1 : task?.target ? Math.min(0.99, watched / task.target) : 0;
  const rewardName = questRewardName(quest, nitro), title = t("EQa7os", { questName: quest.config.messages.quest_name });
  const reward = t(status?.completed_at && !status.claimed_at ? "NRp4K4" : "12IWP2", { rewardName });
  if (!task) return null;
  return <Modal size="dynamic" className="quest-video-dialog" aria-label={title} onClose={onClose}>
    <QuestVideo quest={quest} task={task} onProgress={setWatched} onSponsor={() => openSponsor(quest)} />
    {isShareable(quest) && <div className="quest-video-share"><Tooltip text={t("WmfZHZ")}><Button variant="overlay-secondary" size="small" icon={LinkIcon} aria-label={t("RDE0Sc")} onClick={() => copyQuestLink(quest)} /></Tooltip></div>}
    <footer className="quest-video-footer">
      {!expired && <Tooltip text={reward}><button className="quest-video-reward wc-focus-ring" disabled={!status?.completed_at} aria-label={reward} onClick={() => { onClose(); openReward(quest); }}>
        <ProgressRing ratio={ratio} size={48} text={percent(ratio)}><QuestRewardTile quest={quest} size={36} playing={false} /></ProgressRing>
      </button></Tooltip>}
      <Tooltip text={t("EuHF34")}><button className="quest-video-sponsor wc-focus-ring" onClick={() => openSponsor(quest)}>
        <Text variant="heading-sm/medium" color="text-strong" lineClamp={1}>{title}</Text>
        <span><CircleCheckIcon size="xs" aria-hidden /><Text variant="heading-xs/medium" color="text-subtle" lineClamp={1}>{quest.config.messages.game_publisher}</Text>
          {quest.config.cta_config?.subtitle?.trim() && <Text variant="heading-xs/medium" color="text-subtle" lineClamp={1} className="quest-video-tagline">{quest.config.cta_config.subtitle}</Text>}</span>
      </button></Tooltip>
      <div className="quest-video-actions"><ClaimButton quest={quest} onClose={onClose} /><Button fullWidth onClick={() => openSponsor(quest)}>{sponsorLabel(quest)}</Button></div>
    </footer>
  </Modal>;
}

export function openVideoQuest(initial: Quest, surface: QuestSurface) {
  const quest = useQuestStore.getState().quests.get(initial.id) ?? initial, status = quest.user_status;
  if (!status?.completed_at && Date.parse(useQuestStore.getState().suspendedUntil ?? "") > Date.now()) return openSuspendedDialog();
  if (!status?.enrolled_at && !isExpiredState(questState(quest)) && !useQuestStore.getState().busy.has(quest.id)) {
    void enrollQuest(quest.id, surface).catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) openAlert({ title: t("R0RpRX"), body: t("OXD41D") });
    });
  }
  openQuestModal((close) => <VideoDialog quest={quest} onClose={close} />);
}
