import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Modal, RadioIndicator, Text, TextArea, TextInput } from "@/components/common";
import { t } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { openAlert } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { complete, firstPage, nextPage, readChoices, responseValues, visibleQuestions, writeChoices, type EmbeddedQuestion, type EmbeddedSurvey, type Position, type Responses } from "./qualtrics";
import { SurveyHTML } from "./SurveyHTML";
import "./survey.css";

function Choices({ id, question, value, onChange }: { id: string; question: EmbeddedQuestion; value: string; onChange(value: string): void }) {
  const picked = readChoices(value), single = question.Selector === "SAVR";
  const pick = (choice: string, text?: string) => {
    const others = single ? [] : picked.filter((item) => item.id !== choice);
    return onChange(writeChoices([...others, { id: choice, text }]));
  };
  return <div className="survey-radios" role={single ? "radiogroup" : "group"} aria-labelledby={`${id}-label`}>{Object.entries(question.Choices ?? {}).map(([choice, { Display, TextEntry }]) => {
    const current = picked.find((item) => item.id === choice), label = <span dir="auto"><SurveyHTML html={Display} /></span>;
    return <div key={choice} className="survey-choice">
      {single ? <label className="survey-radio"><input type="radio" className="hiddenVisually" name={id} checked={!!current} onChange={() => pick(choice)} /><RadioIndicator selected={!!current} standalone />{label}</label>
        : <Checkbox checked={!!current} onChange={(on) => on ? pick(choice) : onChange(writeChoices(picked.filter((item) => item.id !== choice)))}>{label}</Checkbox>}
      {TextEntry === "true" && <div className="survey-choiceText"><TextInput aria-labelledby={`${id}-label`} disabled={!current} value={current?.text ?? ""} onChange={(text) => pick(choice, text)} /></div>}
    </div>;
  })}</div>;
}

function Question({ id, question, value, onChange }: { id: string; question: EmbeddedQuestion; value: string; onChange(value: string): void }) {
  if (!["MC", "TE", "DB"].includes(question.QuestionType)) return null;
  const name = `survey-question-${id}`;
  return <div className="survey-question" role="group" aria-labelledby={`${name}-label`}>
    <Text id={`${name}-label`} tag="div" variant="body-lg/normal" color="text-strong"><SurveyHTML html={question.QuestionText_Unsafe ?? ""} /></Text>
    {question.QuestionType === "MC" && <Choices id={name} question={question} value={value} onChange={onChange} />}
    {question.QuestionType === "TE" && (question.Selector === "SL" ? <TextInput aria-labelledby={`${name}-label`} value={value} onChange={onChange} />
      : <TextArea aria-labelledby={`${name}-label`} rows={4} value={value} onChange={onChange} />)}
  </div>;
}

function EmbeddedSurveyDialog({ id, survey, onClose }: { id: string; survey: EmbeddedSurvey; onClose(): void }) {
  const [position, setPosition] = useState<Position | null>(() => firstPage(survey));
  const [responses, setResponses] = useState<Responses>({});
  const seen = useRef(new Set<string>());
  const shown = position ? visibleQuestions(survey, position, responses) : [];
  function next() {
    if (!position) return;
    for (const question of shown) seen.current.add(question);
    let target = nextPage(survey, position, responses);
    while (target && !visibleQuestions(survey, target, responses).length) target = nextPage(survey, target, responses);
    if (!target) void api("POST", `/users/@me/embedded-surveys/${id}/responses`, { values_json: JSON.stringify(responseValues(survey, responses, seen.current)) })
      .catch((error: unknown) => console.error("[surveys] answers were not saved", error));
    setPosition(target);
  }
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (position && !shown.length) next();
  });
  if (!position) return <Modal title={t("OSqLUF")} onClose={onClose} footer={<Button onClick={onClose}>{t("i4jeWR")}</Button>}>
    <Text variant="body-md/normal">{t("2scvdw")}</Text><Text variant="body-md/normal">{t("chZxOD")}</Text>
  </Modal>;
  const leave = () => {
    openAlert({ title: t("T9Sx3z"), body: t("iCK6G0"), cancelText: t("oEAioF"), confirmText: t("p89ACt"), variant: "danger", onConfirm: onClose });
    return false as const;
  };
  return <Modal title={t("OSqLUF")} onClosing={leave} onClose={onClose} footer={<Button disabled={!complete(survey, shown, responses)} onClick={next}>{t("PDTjLN")}</Button>}>
    <div className="survey-page">{shown.map((question) => <Question key={question} id={question} question={survey.Questions[question]} value={responses[question] ?? ""}
      onChange={(value) => setResponses((current) => ({ ...current, [question]: value }))} />)}</div>
  </Modal>;
}

export async function openEmbeddedSurvey(id: string) {
  const survey = await api<EmbeddedSurvey>("GET", `/users/@me/embedded-survey/${id}`);
  openModal((close) => <EmbeddedSurveyDialog id={id} survey={survey} onClose={close} />);
}
