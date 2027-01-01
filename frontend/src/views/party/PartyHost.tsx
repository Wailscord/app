import { useCallback, useEffect, useState } from "react";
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

const TOAST_TIME = 6000;

export const partyVolume = () => useLiveVoice.getState().call ? 0.1 : 1;

function Trophy({ rarity, unlocked }: { rarity: Achievement["rarity"]; unlocked: boolean }) {
  return <span className="partyTrophy" aria-hidden>
    <TrophyIcon size="custom" width={26} height={26} color={unlocked ? RARITY_COLORS[rarity] : "var(--primary-400)"} />
    {!unlocked && <span className="partyTrophyCorner"><LockIcon size="custom" width={12} height={12} color="var(--primary-400)" /></span>}
    {unlocked && rarity === LEGENDARY && <span className="partyTrophyCorner"><PartyPopper size={12} /></span>}
  </span>;
}

export function AchievementRow({ achievement, date }: { achievement: Achievement; date?: number }) {
  const unlocked = date != null;
  const { hidden, rarity, description, onAction } = achievement;
  const body = <>
    <Trophy rarity={rarity} unlocked={unlocked} />
    <div>
      <Text variant="body-md/medium" color={unlocked ? "text-strong" : "text-muted"}>{achievementName(achievement)}</Text>
      <Text variant="body-xs/normal" color={unlocked ? "text-default" : "text-muted"}>{hidden && !unlocked ? "?????" : t(description)}</Text>
    </div>
    {unlocked && <Text className="partyAchievementDate" variant="footnote/semibold" color="text-muted">{calendarFormat(date)}</Text>}
  </>;
  return onAction && unlocked ? <Clickable className="partyAchievement" onClick={onAction}>{body}</Clickable> : <div className="partyAchievement">{body}</div>;
}

const diamonds = [{ x: 10.1968, y: 7, edge: 14.4203 }, { x: 27.3936, y: 0.59021, edge: 23.4851 }, { x: 44.5903, y: 7, edge: 14.4203 }];

function Flair({ color }: { color: string }) {
  return <svg className="partyToastFlair" width="48" height="28" viewBox="0 0 55 34" fill={color} aria-hidden>
    {diamonds.map(({ x, y, edge }) => <rect key={x} x={x} y={y} width={edge} height={edge} transform={`rotate(45 ${x} ${y})`} fill="var(--background-surface-highest)" />)}
    <rect x="10.1968" y="13" width="6" height="6" transform="rotate(45 10.1968 13)" />
    <path d="M27.3936 4.39355L34.1233 16.2873L27.3936 28.1811L20.6638 16.2873L27.3936 4.39355Z" />
    <rect x="44.5903" y="13" width="6" height="6" transform="rotate(45 44.5903 13)" />
  </svg>;
}

function AchievementToast({ achievement, done }: { achievement: Achievement; done(): void }) {
  const { rarity, description, onAction } = achievement;
  useEffect(() => {
    if (usePartyMode.getState().comboSoundsEnabled) playSound("poggermode_achievement_unlock", partyVolume());
    const timer = setTimeout(done, TOAST_TIME);
    return () => clearTimeout(timer);
  }, [done]);
  const body = <>
    <Trophy rarity={rarity} unlocked />
    <div>
      <Text variant="body-md/semibold" color="text-strong">{achievementName(achievement)}</Text>
      <Text variant="body-xs/medium">{t(description)}</Text>
    </div>
    <Flair color={RARITY_COLORS[rarity]} />
  </>;
  return onAction ? <Clickable className="partyToast" onClick={onAction}>{body}</Clickable> : <div className="partyToast">{body}</div>;
}

function AchievementToasts() {
  const [queue, setQueue] = useState<AchievementId[]>([]);
  const next = useCallback(() => setQueue(([, ...rest]) => rest), []);
  useEffect(() => onAchievement((id) => setQueue((ids) => [...ids, id])), []);
  const achievement = ACHIEVEMENTS.find(({ id }) => id === queue[0]);
  if (!achievement) return null;
  return <Layer><div className="partyToasts" role="status" aria-live="polite" aria-label={t("MPpEUA")}>
    <AchievementToast key={achievement.id} achievement={achievement} done={next} />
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
