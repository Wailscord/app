import { useEffect, useRef, useState } from "react";
import { Button, Text, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { CheckmarkLargeBoldIcon, LinkExternalMediumIcon, MoreHorizontalIcon, OrbsIcon } from "@/icons";
import { useQuestStore } from "@/stores/quests";
import { useCurrentUser } from "@/stores/user";
import { questDefaultTask, questLink, questProgress, questRewardName, type Quest } from "./data";
import { openBlockedDialog } from "./dialogs";
import { QuestInstruction, percent } from "./instructions";
import { QuestCTA } from "./QuestCTA";
import { QuestMenu } from "./QuestMenu";
import { OrbMultiplier, ProgressRing, QuestBadge, QuestHeroArt, QuestRewardTile } from "./QuestParts";
import { openSponsor } from "./SplitModal";
import { QuestContent, Reward, hasNitro, hasReward, orbMultiplier, questState } from "./state";

function useHeight() {
  const ref = useRef<HTMLDivElement>(null), [height, setHeight] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, height] as const;
}

function Actions({ quest }: { quest: Quest }) {
  const blocked = useQuestStore((state) => state.enrollmentBlockedUntil != null) && questState(quest) === "unenrolled", sponsor = questLink(quest.config.cta_config?.link);
  return <div className="quest-series-actions">
    {sponsor && (blocked ? <Button variant="secondary" fullWidth onClick={() => openSponsor(quest)}>{quest.config.cta_config?.button_label}</Button>
      : <Tooltip text={t("LLLLPD")}><Button variant="secondary" icon={LinkExternalMediumIcon} aria-label={t("LLLLPD")} onClick={() => openSponsor(quest)} /></Tooltip>)}
    {blocked ? <Button fullWidth onClick={openBlockedDialog}>{t("vY9GgG")}</Button> : <QuestCTA quest={quest} place="shelf" size="medium" />}
  </div>;
}

export function QuestSeriesCard({ quest }: { quest: Quest }) {
  const nitro = hasNitro(useCurrentUser()), [hovered, setHovered] = useState(false), [area, areaHeight] = useHeight(), [reveal, revealHeight] = useHeight();
  const task = questDefaultTask(quest), ratio = task ? questProgress(quest, task) : 0, done = !!quest.user_status?.completed_at;
  return <article className="quest-series-tile" data-hovered={hovered || undefined} aria-label={quest.config.messages.quest_name} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setHovered(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setHovered(false); }}>
    <div className="quest-series-banner" aria-hidden><QuestHeroArt quest={quest} playing={hovered} /></div><div className="quest-series-blend" aria-hidden />
    <div className="quest-series-badges"><QuestBadge quest={quest} /></div>
    <div className="quest-series-menu"><QuestMenu quest={quest} surface={QuestContent.Home}><Button size="small" variant="overlay-secondary" icon={MoreHorizontalIcon} aria-label={t("DEoVWZ")} /></QuestMenu></div>
    <div className="quest-series-body">
      <div className="quest-series-area" ref={area}><div style={{ transform: `scale(${Math.min(1, areaHeight / 120)})` }}>
        <ProgressRing ratio={ratio} size={120} text={percent(ratio)}><QuestRewardTile quest={quest} size={108} playing={hovered} />
          {done && <span className="quest-series-done"><CheckmarkLargeBoldIcon size="md" aria-hidden /></span>}</ProgressRing>
      </div></div>
      <Text variant="body-sm/normal" color="text-strong" lineClamp={1} className="quest-series-publisher">{quest.config.messages.game_publisher}</Text>
      <div className="quest-series-name">{hasReward(quest, Reward.Orbs) && <OrbsIcon size="xs" color="var(--text-strong)" aria-hidden />}
        <Text variant="body-md/semibold" color="text-strong" lineClamp={1}>{questRewardName(quest, nitro)}</Text></div>
      <div className="quest-series-reveal" style={{ height: hovered ? revealHeight + 8 : 0 }}><div ref={reveal}>
        <Text variant="body-xs/medium" color="text-muted" lineClamp={4}><QuestInstruction quest={quest} /></Text>
        <div className="quest-series-promoted"><Text tag="span" variant="body-xs/normal" color="text-muted">{t("o6FLcF")}</Text>{orbMultiplier(quest) != null && <OrbMultiplier quest={quest} underlined />}</div>
        <Actions quest={quest} />
      </div></div>
    </div>
  </article>;
}
