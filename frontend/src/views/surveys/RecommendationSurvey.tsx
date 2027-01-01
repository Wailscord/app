import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore, type FocusEvent, type KeyboardEvent } from "react";
import { Button, Text, TextArea, Tooltip } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { CheckmarkSmallIcon, ClipboardCheckIcon, XLargeIcon } from "@/icons";
import { DiscordService } from "@/platform/native";
import { getDraft } from "@/stores/local";
import { useLurkingStore } from "@/stores/lurking";
import { getSelectedChannelId } from "@/stores/selected";
import { hideSurvey, markSurveySeen, surveyAction, useSurveys, type Survey } from "@/stores/surveys";
import { useCurrentUser } from "@/stores/user";
import { inVoice } from "@/stores/voiceState";
import { useSettingsModal } from "@/views/settings/store";
import "./recommendationSurvey.css";

const rows = [[0, 1, 2, 3, 4, 5], [6, 7, 8, 9, 10]];

function watchWindow(change: () => void) {
  for (const name of ["focus", "blur"]) window.addEventListener(name, change);
  for (const name of ["visibilitychange", "fullscreenchange"]) document.addEventListener(name, change);
  return () => {
    for (const name of ["focus", "blur"]) window.removeEventListener(name, change);
    for (const name of ["visibilitychange", "fullscreenchange"]) document.removeEventListener(name, change);
  };
}

function useCardVisible() {
  const modal = useModalOpen(), settings = useSettingsModal((state) => state.open), [seen, setSeen] = useState(false);
  const free = useSyncExternalStore(watchWindow, () => !document.hidden && !document.fullscreenElement) && !modal && !settings;
  const focused = useSyncExternalStore(watchWindow, () => document.hasFocus());
  const visible = free && (focused || seen);
  useEffect(() => { if (visible) setSeen(true); }, [visible]);
  return { visible, seen };
}

function Scores({ labelledBy, describedBy, value, onChange }: { labelledBy: string; describedBy: string; value: number | null; onChange(score: number): void }) {
  return <div className="recommendation-rows" role="group" aria-labelledby={labelledBy} aria-describedby={describedBy}>{rows.map((row) => <div key={row[0]}>
    {row.map((score) => <Button key={score} variant={value === score ? undefined : "secondary"} aria-pressed={value === score} aria-label={t("BcGrrr", { score })}
      onClick={() => onChange(score)}>{score}</Button>)}
  </div>)}</div>;
}

function Card({ survey, account }: { survey: Survey; account: string }) {
  const [responseId] = useState(() => crypto.randomUUID()), [step, setStep] = useState<"score" | "reason" | "thanks">("score");
  const [score, setScore] = useState<number | null>(null), [text, setText] = useState(""), [busy, setBusy] = useState(false);
  const { visible, seen } = useCardVisible(), id = useId(), opener = useRef<HTMLElement>(null), card = useRef<HTMLDivElement>(null);
  const track = (action: "shown" | "dismissed" | "submitted") =>
    DiscordService.trackSurvey(account, { surveyId: survey.id, responseId, action, score, text: action === "submitted" ? text : "" });
  const shown = useEffectEvent(() => {
    void track("shown").catch(() => { });
    void markSurveySeen(survey).catch(() => { });
  });
  useEffect(() => { if (seen) shown(); }, [seen]);
  function close() {
    if (card.current?.contains(document.activeElement) && opener.current?.isConnected) opener.current.focus();
    if (step !== "thanks") void track("dismissed").catch(() => { });
    hideSurvey(survey);
  }
  async function submit() {
    setBusy(true);
    try { await track("submitted"); setStep("thanks"); }
    catch { showToast(t("F8FvUy"), { kind: "error" }); }
    finally { setBusy(false); }
  }
  function remember(event: FocusEvent) {
    if (event.relatedTarget instanceof HTMLElement && !event.currentTarget.contains(event.relatedTarget)) opener.current = event.relatedTarget;
  }
  function escape(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    event.preventDefault(); event.stopPropagation(); close();
  }
  const thanks = step === "thanks";
  return <div ref={card} hidden={!visible} className="recommendation-card" role="region" aria-label={t("h/+y3n")} onFocusCapture={remember} onKeyDown={escape}>
    <div className="hiddenVisually" role="status">{visible && t(thanks ? "kZbFIO" : "8I9sPr")}</div>
    <div className="recommendation-body">
      <header><ClipboardCheckIcon size="xs" color="var(--icon-subtle)" aria-hidden /><Text variant="heading-sm/semibold" color="text-subtle">{t("h/+y3n")}</Text>
        <div className="recommendation-close"><Tooltip text={t("cpT0Cq")}><Button variant="icon-only" size="small" icon={XLargeIcon} aria-label={t("cpT0Cq")} onClick={close} /></Tooltip></div></header>
      {thanks ? <div className="recommendation-thanks"><span aria-hidden><CheckmarkSmallIcon size="md" color="currentColor" /></span>
        <Text variant="heading-md/semibold">{t("kZbFIO")}</Text><Text variant="body-sm/normal" color="text-subtle">{t("4xWajj")}</Text></div>
        : <><Text id={`${id}-question`} variant="heading-md/semibold">{t(step === "score" ? "hgrowF" : "nUuUpI")}</Text>
          {step === "score" ? <div className="recommendation-scale"><Text id={`${id}-scale`} variant="body-xs/normal" color="text-subtle">{t("8h0pcW")}</Text>
            <Scores labelledBy={`${id}-question`} describedBy={`${id}-scale`} value={score} onChange={setScore} /></div>
            : <TextArea aria-labelledby={`${id}-question`} helperText={t("oQE6BC")} value={text} onChange={setText} maxLength={500} rows={3} autoFocus />}</>}
    </div>
    <footer>{thanks ? <Button variant="secondary" autoFocus onClick={close}>{t("i4jeWR")}</Button>
      : step === "score" ? <Button disabled={score === null} onClick={() => setStep("reason")}>{t("PDTjLN")}</Button>
        : <Button submitting={busy} onClick={() => void submit()}>{t("geKm7t")}</Button>}</footer>
  </div>;
}

function useSurveyTimer() {
  const ready = useLurkingStore((state) => state.connected && !!state.sessionId), asked = useRef(false), modal = useModalOpen();
  const busy = useEffectEvent(() => {
    const channel = getSelectedChannelId();
    return modal || useSettingsModal.getState().open || inVoice() || !!channel && getDraft(channel) !== "" || !!useSurveys.getState().current;
  });
  useEffect(() => {
    if (!ready || asked.current) return;
    let timer = window.setTimeout(function ask() {
      if (busy()) { timer = window.setTimeout(ask, 30_000); return; }
      asked.current = true;
      surveyAction("nps_trigger");
    }, 60_000);
    return () => clearTimeout(timer);
  }, [ready]);
}

export function RecommendationSurvey() {
  useSurveyTimer();
  const account = useCurrentUser()?.id, survey = useSurveys((state) => state.current);
  return account && survey?.nps ? <Card key={`${account}:${survey.key}`} survey={survey} account={account} /> : null;
}
