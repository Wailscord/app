import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Button, Text, TextArea } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import { getDraft } from "@/stores/local";
import { useLurkingStore } from "@/stores/lurking";
import { getSelectedChannelId } from "@/stores/selected";
import { hideSurvey, markSurveySeen, surveyAction, useCurrentSurvey, useSurveyCards, useSurveys, type Survey } from "@/stores/surveys";
import { useCurrentUser } from "@/stores/user";
import { inVoice } from "@/stores/voiceState";
import { useSettingsModal } from "@/views/settings/store";
import { EmbeddedCard } from "./EmbeddedCard";
import { Scores, SurveyCard } from "./SurveyCard";

const scores = [[0, 1, 2, 3, 4, 5], [6, 7, 8, 9, 10]];

function Card({ survey, account }: { survey: Survey; account: string }) {
  const [responseId] = useState(() => crypto.randomUUID()), [step, setStep] = useState<"score" | "reason" | "thanks">("score");
  const [score, setScore] = useState<number | null>(null), [text, setText] = useState(""), [busy, setBusy] = useState(false), id = useId();
  const track = (action: "shown" | "dismissed" | "submitted") =>
    DiscordService.trackSurvey(account, { surveyId: survey.id, responseId, action, score, text: action === "submitted" ? text : "" });
  function shown() {
    void track("shown").catch(() => { });
    void markSurveySeen(survey).catch(() => { });
  }
  function close() {
    if (step !== "thanks") void track("dismissed").catch(() => { });
    hideSurvey(survey);
  }
  async function submit() {
    setBusy(true);
    try { await track("submitted"); setStep("thanks"); }
    catch { showToast(t("F8FvUy"), { kind: "error" }); }
    finally { setBusy(false); }
  }
  return <SurveyCard title={t("h/+y3n")} invitation={t("8I9sPr")} thanks={step === "thanks" ? t("4xWajj") : undefined} onShow={shown} onClose={close}
    footer={step === "score" ? <Button disabled={score === null} onClick={() => setStep("reason")}>{t("PDTjLN")}</Button>
      : <Button submitting={busy} onClick={() => void submit()}>{t("geKm7t")}</Button>}>
    <Text id={`${id}-question`} variant="heading-md/semibold">{t(step === "score" ? "hgrowF" : "nUuUpI")}</Text>
    {step === "score" ? <div className="recommendation-scale"><Text id={`${id}-scale`} variant="body-xs/normal" color="text-subtle">{t("8h0pcW")}</Text>
      <Scores<number> labelledBy={`${id}-question`} describedBy={`${id}-scale`} value={score} onChange={setScore} rows={scores.map((row) => row.map((value) => ({ value, text: value, label: t("BcGrrr", { score: value }) })))} /></div>
      : <TextArea aria-labelledby={`${id}-question`} helperText={t("oQE6BC")} value={text} onChange={setText} maxLength={500} rows={3} autoFocus />}
  </SurveyCard>;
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
  const account = useCurrentUser()?.id, survey = useCurrentSurvey(), cards = useSurveyCards();
  if (!account || !survey) return null;
  const key = `${account}:${survey.key}`;
  if (survey.nps) return <Card key={key} survey={survey} account={account} />;
  return survey.embedded && cards ? <EmbeddedCard key={key} survey={survey} /> : null;
}
