import { useEffect, useState } from "react";
import { Text } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { t, tx } from "@/i18n";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { useLurkingStore } from "@/stores/lurking";
import { assetURL } from "@/utils/cdn";
import { useCurrentUser } from "@/stores/user";
import { loadNitroCredits, partialNitro, roundedTime, timeLeft, type PartialNitro } from "@/views/settings/nitroCreditData";
import type { TrialOffer } from "@/platform/native";
import { trialEnd, trialPeriod } from "./offers";

const HOUR = 3_600_000, creditSource = 2, trialSource = 3;
export function useNitroCredit(freeWeek = false): PartialNitro | undefined {
  const user = useCurrentUser(), connected = useLurkingStore((state) => state.connected && !!state.sessionId);
  const source = (user?.premium_state as { premium_source?: number } | undefined)?.premium_source;
  const running = connected && !!user?.premium_type && (source === creditSource || freeWeek && source === trialSource);
  const [credit, setCredit] = useState<PartialNitro>();
  useEffect(() => {
    if (!running) return;
    let mounted = true;
    loadNitroCredits(privatePanelSession(() => mounted)).then((rows) => { if (mounted) setCredit(partialNitro(rows, undefined)); }, () => {});
    return () => { mounted = false; setCredit(undefined); };
  }, [running, user?.id]);
  return running && credit?.active ? credit : undefined;
}
export function creditEnds(credit: PartialNitro): string {
  const { days, hours, minutes } = roundedTime(Math.max(0, credit.end - Date.now()));
  return days ? t("xQ3zuN", { days }) : hours ? t("SFU7QN", { hours }) : t("Y4FNdL", { minutes });
}
export const freeWeekDays = (credit: PartialNitro) => Math.max(1, Math.floor(Math.max(0, credit.end - Date.now()) / (24 * HOUR)));
export const creditLeft = (credit: PartialNitro) => timeLeft(Math.max(0, credit.end - Date.now()));

export function CreditBanner({ credit, trial, freeWeek = false }: { credit: PartialNitro; trial?: TrialOffer; freeWeek?: boolean }) {
  const total = Math.ceil(Math.max(0, credit.end - Date.now()) / HOUR);
  const whole = total % 24 === 23 ? total + 1 : total, days = Math.floor(whole / 24), hours = whole % 24;
  if (freeWeek) return <InlineNotice>{t("rzTJXq", { days: Math.max(1, days) })}</InlineNotice>;
  if (!days && !hours) return null;
  const values = { days, hours, trialPeriod: trial && trialPeriod(trial), trialEnd: trial && trialEnd(trial) };
  const keys = trial ? ["8VIDrU", "5e2wY0", "sQcCKt"] as const : ["6r9LLp", "c2BbVA", "8Xm6uL"] as const;
  const text = tx(keys[days && hours ? 0 : days ? 1 : 2], values);
  return trial ? <Text variant="body-sm/normal" className="nitroCreditTrial">{text}</Text> :
    <div className="nitroCreditBanner"><img src={assetURL("3a86a8f56102a71f.svg")} alt="" /><Text variant="body-sm/medium">{text}</Text></div>;
}
