import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button, Text, TextArea } from "@/components/common";
import { t } from "@/i18n";
import { ArrowSmallRightIcon } from "@/icons";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { hideSurvey, markSurveySeen, type Survey } from "@/stores/surveys";
import { cardTemplate, responseValues, type CardTemplate, type EmbeddedSurvey, type Responses } from "./qualtrics";
import { Scores, SurveyCard } from "./SurveyCard";

type Submission = "idle" | "sending" | "sent" | "retry" | "failed";

async function send(id: string, details: EmbeddedSurvey, answers: Responses): Promise<Submission> {
  try {
    const { responseId } = await api<{ responseId?: string }>("POST", `/users/@me/embedded-surveys/${id}/responses`, { values_json: JSON.stringify(responseValues(details, answers, new Set())) });
    return responseId && /^R_[a-zA-Z0-9]+$/.test(responseId) ? "sent" : "failed";
  } catch (error) {
    return error instanceof DiscordAPIError && (error.status === 400 || error.status === 429) ? "retry" : "failed";
  }
}

function Rating({ labelledBy, choices, value, onChange }: { labelledBy: string; choices: CardTemplate["choices"]; value: string | null; onChange(id: string): void }) {
  return <div>
    <Scores labelledBy={labelledBy} value={value} onChange={onChange}
      rows={[choices.map(({ id, label }, index) => ({ value: id, text: index + 1, label: t("F7VzXA", { number: index + 1, label }) }))]} />
    <div className="recommendation-ends" aria-hidden>{[choices[0], choices[choices.length - 1]].map(({ id, label }) =>
      <Text key={id} variant="body-xs/normal" color="text-subtle">{label}</Text>)}</div>
  </div>;
}

function TemplateCard({ survey, details, template }: { survey: Survey; details: EmbeddedSurvey; template: CardTemplate }) {
  const [rating, setRating] = useState<string | null>(null), [text, setText] = useState(""), [commenting, setCommenting] = useState(false);
  const [state, setState] = useState<Submission>("idle"), answers = useRef<Responses>({}), id = useId(), input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (commenting) input.current?.focus(); }, [commenting]);
  async function submit(next: Responses) {
    answers.current = next;
    setState("sending");
    setState(await send(survey.id, details, next));
  }
  const rated = (comment = ""): Responses => ({ [template.rating]: rating ?? "", ...(comment.trim() && { [template.comment]: comment }) });
  function close() {
    if (rating && state === "idle") void send(survey.id, details, rated());
    hideSurvey(survey);
  }
  const sending = state === "sending";
  const footer = !commenting ? <Button icon={ArrowSmallRightIcon} iconPosition="end" disabled={!rating} onClick={() => setCommenting(true)}>{t("PDTjLN")}</Button>
    : state === "retry" ? <Button onClick={() => void submit(answers.current)}>{t("7NqTJn")}</Button>
      : state === "idle" || sending ? <>
        <Button variant="secondary" disabled={sending} onClick={() => void submit(rated())}>{t("5Wxrcd")}</Button>
        <Button submitting={sending} onClick={() => void submit(rated(text))}>{t("geKm7t")}</Button>
      </> : undefined;
  return <SurveyCard title={t("BgGN7g")} invitation={t("GidZkq")} thanks={state === "sent" ? t("ZQGwuV") : undefined} footer={footer}
    onShow={() => void markSurveySeen(survey).catch(() => { })} onClose={close}>
    <Text id={id} variant="body-lg/semibold" color="text-default">{commenting ? template.commentText : template.ratingText}</Text>
    {commenting ? <div>
      <TextArea aria-labelledby={id} textAreaRef={input} rows={4} value={text} onChange={setText} maxLength={500} showCharacterCount placeholder={t("zt+NnY")} disabled={state !== "idle"} />
      {(state === "retry" || state === "failed") && <Text role="alert" variant="body-xs/normal" color="text-feedback-critical">{t(state === "retry" ? "74//2L" : "pAMKaO")}</Text>}
    </div> : <Rating labelledBy={id} choices={template.choices} value={rating} onChange={setRating} />}
  </SurveyCard>;
}

export function EmbeddedCard({ survey }: { survey: Survey }) {
  const [details, setDetails] = useState<EmbeddedSurvey>();
  useEffect(() => {
    let active = true;
    api<EmbeddedSurvey>("GET", `/users/@me/embedded-survey/${survey.id}`).then((value) => { if (active) setDetails(value); },
      (error: unknown) => console.error("[surveys] the survey was not loaded", error));
    return () => { active = false; };
  }, [survey.id]);
  const template = useMemo(() => details && cardTemplate(details), [details]);
  return details && template ? <TemplateCard survey={survey} details={details} template={template} /> : null;
}
