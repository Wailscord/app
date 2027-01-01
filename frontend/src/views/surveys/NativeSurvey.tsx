import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Modal, Spinner, Text } from "@/components/common";
import { t } from "@/i18n";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { InlineNotice } from "@/views/settings/ui";
import { Conjoint, MaxDiff } from "./comparisons";
import { ChoiceQuestion, errorText, MatrixQuestion, QuestionFrame, questionId, ScaleQuestion, WrittenQuestion, type QuestionProps } from "./fields";
import { RankQuestion } from "./RankQuestion";
import { checkPage, choiceBody, findAnswer, finished, lastPage, readPage, replaceAnswer, startingAnswers, type SurveyAnswer, type SurveyError, type SurveyPage } from "./session";
import "./survey.css";

type Failure = "unavailable" | "rate" | "network";
interface Step { page: SurveyPage; answers: SurveyAnswer[]; errors: SurveyError[]; count: number }

const failure = (error: unknown): Failure => error instanceof DiscordAPIError && error.status === 404 ? "unavailable" : error instanceof DiscordAPIError && error.status === 429 ? "rate" : "network";
const failureText = (kind: Failure, sending: boolean) => t(kind === "unavailable" ? "webc9u" : kind === "rate" ? "OslXYm" : sending ? "XQNwbP" : "0B5BDf");
const open = (page: SurveyPage, count: number): Step => ({ page, answers: startingAnswers(page), errors: page.errors ?? [], count });

function Question(props: QuestionProps) {
  const { question } = props;
  if (choiceBody(question)) return <ChoiceQuestion {...props} />;
  if (question.rank) return <RankQuestion {...props} />;
  if (question.free_text) return <WrittenQuestion {...props} />;
  if (question.scale) return <ScaleQuestion {...props} />;
  if (question.matrix) return <MatrixQuestion {...props} />;
  return question.info ? <QuestionFrame {...props} /> : null;
}

function Page({ step: { page, answers, errors }, change }: { step: Step; change(answers: SurveyAnswer[]): void }) {
  const summary = useRef<HTMLDivElement>(null), id = page.page_id ?? 0;
  useEffect(() => {
    const first = errors.find(({ question_id }) => question_id);
    if (errors.length) (first?.question_id ? document.getElementById(questionId(first.question_id)) : summary.current)?.focus();
  }, [errors]);
  if (finished(page)) return <div className="survey-page"><Text variant="body-md/normal" color="text-default" dir="auto">{page.end_message}</Text></div>;
  const current = (page.progress?.page_index ?? 0) + 1, total = Math.max(page.progress?.estimated_page_count ?? 1, current), label = t("onSd4S", { current, total });
  const general = errors.find(({ question_id }) => !question_id), answer = (target: number, next: SurveyAnswer | null) => change(replaceAnswer(answers, target, next));
  return <div className="survey-page">
    {total > 1 && <div className="survey-progress" role="progressbar" aria-label={label} aria-valuetext={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={current}>
      <div style={{ transform: `translate3d(${current / total * 100 - 100}%, 0, 0)` }} /></div>}
    {errors.length > 0 && <div ref={summary} tabIndex={-1}><InlineNotice type="critical" role="alert">
      {general ? general.message || errorText(general, page) : t("HwqwCr", { count: errors.length })}</InlineNotice></div>}
    {page.questions?.questions?.map((question) => <Question key={question.id} question={question} page={page} answer={findAnswer(answers, question.id)}
      errors={errors.filter(({ question_id }) => question_id === question.id)} onChange={(next) => answer(question.id, next)} />)}
    {page.conjoint && <Conjoint key={page.revision} pageId={id} body={page.conjoint} answer={findAnswer(answers, id)} onChange={(next) => answer(id, next)} />}
    {page.maxdiff && <MaxDiff pageId={id} body={page.maxdiff} answer={findAnswer(answers, id)} onChange={(next) => answer(id, next)} />}
  </div>;
}

export function NativeSurvey({ id, title, onClose }: { id: string; title?: string | null; onClose(): void }) {
  const [step, setStep] = useState<Step>(), [busy, setBusy] = useState(true), [problem, setProblem] = useState<Failure>();
  const active = useRef(true), body = useRef<HTMLDivElement>(null), started = useRef(false);
  const request = useCallback(async (path: string, count: number, data?: object) => {
    setBusy(true);
    setProblem(undefined);
    try {
      const page = readPage(await api("POST", `/surveys/${id}/${path}`, data));
      if (active.current) setStep(open(page, count));
    } catch (error) { if (active.current) setProblem(failure(error)); }
    finally { if (active.current) setBusy(false); }
  }, [id]);
  useEffect(() => {
    active.current = true;
    if (!started.current) { started.current = true; void request("session", 0); }
    return () => { active.current = false; };
  }, [request]);
  useEffect(() => { body.current?.scrollTo({ top: 0 }); }, [step?.count]);
  const heading = title || t("2HrkOr"), close = (brand: boolean) => <Button variant={brand ? undefined : "secondary"} onClick={onClose}>{t("4LP8Gn")}</Button>;
  if (!step) return <Modal title={heading} onClose={onClose} footer={<>{close(false)}{problem === "network" && <Button onClick={() => void request("session", 0)}>{t("TJmuBy")}</Button>}</>}>
    <div className="survey-status" aria-live="polite">{problem ? <Text variant="body-md/normal">{failureText(problem, false)}</Text> : <Spinner aria-label={t("3XUf3j")} />}</div>
  </Modal>;
  function next({ page, answers, count }: Step) {
    const errors = checkPage(page, answers);
    if (errors.length) setStep((current) => current && { ...current, errors });
    else void request("session/submit", count + 1, { page_id: page.page_id, revision: page.revision, answers });
  }
  return <Modal bodyRef={body} title={heading} onClose={onClose} footer={finished(step.page) ? close(true) :
    <Button submitting={busy} onClick={() => next(step)}>{t(lastPage(step.page) ? "GyKIes" : "LH/X6e")}</Button>}>
    {problem && <div className="survey-notice"><InlineNotice type="critical" role="alert">{failureText(problem, true)}</InlineNotice></div>}
    <Page key={step.count} step={step} change={(answers) => setStep({ ...step, answers })} />
  </Modal>;
}
