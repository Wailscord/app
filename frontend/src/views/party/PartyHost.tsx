import { useEffect, useState } from "react";
import { Clickable, Text } from "@/components/common";
import { Layer } from "@/components/common/layer/Layer";
import { LockIcon, TrophyIcon } from "@/icons";
import { t } from "@/i18n";
import { playSound } from "@/stores/notifications";
import { onAchievement, partyActive, usePartyMode } from "@/stores/partyMode";
import type { AchievementId } from "@/stores/partyRules";
import { isTyping, useTypingStore } from "@/stores/typing";
import { calendarFormat } from "@/utils/dates";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { loopSound } from "@/views/audio/RingAlerts";
import { ACHIEVEMENTS, achievementName, LEGENDARY, RARITY_COLORS, type Achievement } from "./achievements";
import { PartyPopper } from "./PartyPopper";
import "./party.css";

export const partyVolume = () => useLiveVoice.getState().call ? 0.1 : 1;

function Trophy({ rarity, unlocked }: { rarity: Achievement["rarity"]; unlocked: boolean }) {
  return <span className="partyTrophy" aria-hidden>
    <TrophyIcon size="custom" width={26} height={26} color={unlocked ? RARITY_COLORS[rarity] : "var(--primary-400)"} />
    {!unlocked && <span className="partyTrophyCorner"><LockIcon size="custom" width={12} height={12} color="var(--primary-400)" /></span>}
    {unlocked && rarity === LEGENDARY && <span className="partyTrophyCorner"><PartyPopper size={12} /></span>}
  </span>;
}

export function AchievementRow({ achievement, date, toast = false }: { achievement: Achievement; date?: number; toast?: boolean }) {
  const unlocked = date != null;
  const { hidden, rarity, description, onAction } = achievement;
  const className = toast ? "partyAchievement partyToast" : "partyAchievement";
  const body = <>
    <Trophy rarity={rarity} unlocked={unlocked} />
    <div>
      <Text variant="body-md/medium" color={unlocked ? "text-strong" : "text-muted"}>{achievementName(achievement)}</Text>
      <Text variant="body-xs/normal" color={unlocked ? "text-default" : "text-muted"}>{hidden && !unlocked ? "?????" : t(description)}</Text>
    </div>
    {unlocked && !toast && <Text className="partyAchievementDate" variant="footnote/semibold" color="text-muted">{calendarFormat(date)}</Text>}
  </>;
  return onAction && unlocked ? <Clickable className={className} onClick={onAction}>{body}</Clickable> : <div className={className}>{body}</div>;
}

function AchievementToasts() {
  const [shown, setShown] = useState<AchievementId[]>([]);
  const unlocked = usePartyMode((s) => s.unlocked);
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const stop = onAchievement((id) => {
      if (usePartyMode.getState().comboSoundsEnabled) playSound("poggermode_achievement_unlock", partyVolume());
      setShown((ids) => [...ids, id]);
      const timer = setTimeout(() => { timers.delete(timer); setShown((ids) => ids.filter((other) => other !== id)); }, 6000);
      timers.add(timer);
    });
    return () => { stop(); for (const timer of timers) clearTimeout(timer); };
  }, []);
  if (!shown.length) return null;
  return <Layer><div className="toastContainer" role="status" aria-live="polite" aria-label={t("MPpEUA")}>
    {ACHIEVEMENTS.filter(({ id }) => shown.includes(id)).map((achievement) => <AchievementRow key={achievement.id} achievement={achievement} date={unlocked[achievement.id]} toast />)}
  </div></Layer>;
}

function Applause({ channelId }: { channelId: string }) {
  const typing = useTypingStore(() => isTyping(channelId));
  const loud = usePartyMode((s) => s.combosEnabled && s.comboSoundsEnabled && (s.combos[channelId]?.multiplier ?? 0) >= 7);
  const playing = typing && loud;
  useEffect(() => {
    if (!playing) return;
    return loopSound("poggermode_applause", partyVolume()).stop;
  }, [playing]);
  return null;
}

export function PartyHost({ channelId }: { channelId: string | null }) {
  const active = usePartyMode(partyActive);
  return <>{active && channelId && <Applause key={channelId} channelId={channelId} />}<AchievementToasts /></>;
}
