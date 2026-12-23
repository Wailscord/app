import { useEffect, useRef, useState, type RefObject } from "react";
import { Text, cx } from "@/components/common";
import { t, tx } from "@/i18n";
import { isComboing, partyActive, usePartyMode } from "@/stores/partyMode";
import { isTyping, useTypingStore } from "@/stores/typing";
import { PartyPopper } from "./PartyPopper";
import { useComboShake } from "./triggers";
import "./party.css";

const TIERS = ["", "var(--brand-500)", "var(--green-360)", "var(--green-360)", "var(--yellow-300)", "var(--yellow-300)", "var(--red-400)", "var(--orange-345)"];
const IDLE = { value: 0, multiplier: 1 };

export function ComboIndicator({ channelId, container }: { channelId: string; container: RefObject<HTMLElement | null> }) {
  useComboShake(container, channelId);
  const typing = useTypingStore(() => isTyping(channelId));
  const combo = usePartyMode((s) => partyActive(s) && s.combosEnabled ? s.combos[channelId] : undefined);
  const live = usePartyMode((s) => partyActive(s) && isComboing(s, s.combos[channelId])) && typing;
  const sent = usePartyMode((s) => s.sent?.channelId === channelId && s.sent.score > 0 ? s.sent : null);
  const last = useRef(IDLE);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (live) setShown(true);
    const timer = setTimeout(setShown, 1000, live);
    return () => clearTimeout(timer);
  }, [live]);
  useEffect(() => { if (live && combo) last.current = combo; }, [live, combo]);
  if (!combo && !sent) return null;
  const { value, multiplier } = live && combo ? combo : last.current;
  const color = TIERS[multiplier];
  return <>
    {sent && <div key={sent.id} className="partyMessageScore" aria-hidden><Text variant="body-sm/semibold">{sent.score}</Text></div>}
    {combo && <div className="partyCombo" data-shown={shown} aria-hidden>
      <Text className="partyComboValue" variant="body-sm/semibold">{value}</Text>
      <div className="partyComboPlate" style={{ color }}>
        <Text className="partyComboName" variant="body-sm/semibold">{tx("6bgVlq", { multiplier })}</Text>
        {multiplier >= 4 && multiplier < 7 && ["Left", "Right"].map((side) => <span key={side} className={cx("partyComboSquare", `party${side}`)} style={{ background: color }} />)}
        {multiplier === 7 && ["Left", "Right"].map((side) => <span key={side} className={cx("partyComboFlair", `party${side}`)}><PartyPopper size={24} /></span>)}
        {multiplier === 1 && <Text className="partyComboTip" variant="body-sm/semibold">{t("b5Cpof")}</Text>}
      </div>
    </div>}
  </>;
}
