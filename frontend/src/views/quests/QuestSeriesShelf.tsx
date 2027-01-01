import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Text, Tooltip } from "@/components/common";
import { CheckmarkLargeBoldIcon, ClockIcon, LockIcon, LockUnlockedIcon, OrbsIcon } from "@/icons";
import { t } from "@/i18n";
import { Carousel } from "@/screens/AppShell/Carousel";
import { useQuestStore, type QuestSeries } from "@/stores/quests";
import { useCurrentUser } from "@/stores/user";
import { questAsset, questDefaultTask, questProgress, questRewardName, questRewards, type Quest } from "./data";
import { QuestSeriesCard } from "./QuestSeriesCard";
import "./questSeries.css";

function RewardArt({ quest }: { quest: Quest }) {
  const reward = questRewards(quest)[0], src = questAsset(quest.id, reward?.asset);
  if (src) return <img alt="" src={src} />;
  return reward?.type === 4 ? <OrbsIcon aria-hidden /> : null;
}

function ProgressRing({ ratio, children }: { ratio: number; children: ReactNode }) {
  return <span className="quest-series-ring" style={{ backgroundImage: `conic-gradient(var(--status-positive) ${ratio * 100}%, var(--border-strong) 0)` }}>
    <span>{children}</span>
  </span>;
}

export function QuestSeriesShelf({ series, now, taskLabel, openReward }: {
  series: QuestSeries; now: number; taskLabel: (quest: Quest) => string; openReward: () => void;
}) {
  const { hero, reward, quests, completed, complete, claimed } = series;
  const premium = useCurrentUser()?.premium_type === 2;
  const busy = useQuestStore((s) => s.busy.has(reward.id));
  const total = quests.length, type = questRewards(reward)[0].type;
  const title = type === 1 ? t("UvvTv6") : type === 3 ? t("nWBLJi") : type === 4 ? t("br9VB+") : questRewardName(reward, premium);
  const hours = Math.max(1, Math.floor((Date.parse(hero.ends_at ?? "") - now) / 3_600_000));
  const shelf = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const timeout = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timeout.current), []);
  function highlight(index: number) {
    shelf.current?.querySelectorAll(":scope .carousel-rail > *")[index]?.scrollIntoView({ block: "nearest", inline: "nearest" });
    setSelected(index);
    window.clearTimeout(timeout.current);
    timeout.current = window.setTimeout(() => setSelected(null), 4000);
  }
  return <section className="quest-series" aria-label={title}>
    <header>
      <button className="quest-series-badge wc-focus-ring" onClick={() => highlight(0)} aria-label={t("mNK32X")}>
        <ProgressRing ratio={completed.size / total}><RewardArt quest={reward} /></ProgressRing>
      </button>
      <div><Text variant="body-xs/medium" lineClamp={1}>{reward.config.messages.game_publisher}</Text><Text tag="h2" variant="display-xs" color="text-strong" lineClamp={1}>{title}</Text></div>
      <Text tag="span" variant="body-xs/semibold" color="none" className="textBadge textBadgeExpressive quest-series-time"><ClockIcon size="xxs" aria-hidden /><span>{hours >= 24 ? t("TuX+HW", { days: Math.floor(hours / 24) }) : t("jvorWm", { hours })}</span></Text>
    </header>
    <div ref={shelf}><Carousel className="quest-series-shelf" variant="secondary">
      <div className="quest-series-checklist" data-selected={selected === 0}>
        <div className="quest-series-reward">
          <ProgressRing ratio={completed.size / total}>
            <RewardArt quest={reward} /><span className="quest-series-count">{completed.size}/{total}</span>
          </ProgressRing>
          <div>
            <Text variant="body-md/semibold" color="text-strong">{questRewardName(reward, premium)}</Text>
            <Text role="status" variant="body-xs/medium" color="text-subtle">{claimed ? t("B2FrZ9") : t("Okjub1", { completed: completed.size, total })}</Text>
          </div>
          <div><Tooltip text={t("DHHjEO", { count: total })} shouldShow={!claimed && !complete ? undefined : false}><span>
            <Button fullWidth onClick={openReward} variant={claimed ? "secondary" : "expressive"} icon={claimed ? undefined : complete ? LockUnlockedIcon : LockIcon}
              disabled={!claimed && !complete} submitting={busy}>{t(claimed ? "vTgCWx" : "cfY4PE")}</Button></span></Tooltip>
          </div>
        </div>
        <div className="quest-series-tasks">
          <Text variant="heading-lg/semibold" color="text-strong">{total <= 2 ? t("gsBH1Z") : t("YUUS6I", { count: total })}</Text>
          <Text variant="body-xs/semibold" color="text-subtle">{t("tXrSEX")}</Text>
          <div className="quest-series-list">{quests.map((quest, index) => {
            const done = completed.has(quest.id), task = questDefaultTask(quest, now);
            return <button key={quest.id} className="quest-series-task wc-focus-ring" onClick={() => highlight(index + 1)}>
              <ProgressRing ratio={done ? 1 : task ? questProgress(quest, task) : 0}>
                <RewardArt quest={quest} />{done && <span className="quest-series-done"><CheckmarkLargeBoldIcon size="xs" aria-hidden /></span>}
              </ProgressRing>
              <span>
                <Text variant="body-sm/medium">{hero.features?.includes(3) ? quest.config.messages.quest_name : taskLabel(quest)}</Text>
                {done && <Text variant="body-sm/normal" color="text-muted" className="quest-series-completed">{t("vlGTLf")}</Text>}
                <Text variant="body-sm/normal" color="text-muted" className="quest-series-task-reward">{questRewardName(quest, premium)}</Text>
              </span>
            </button>;
          })}</div>
        </div>
      </div>
      {quests.map((quest, index) => <div key={quest.id} className="quest-series-card" data-selected={selected === index + 1}><QuestSeriesCard quest={quest} /></div>)}
    </Carousel></div>
  </section>;
}
