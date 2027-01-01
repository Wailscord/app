import { Fragment, type ReactNode } from "react";
import { Checkbox, RadioIndicator, Select, Text, TextArea, TextInput, type TextInputProps } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import { t } from "@/i18n";
import { Markdown, parseEmbedTitle } from "@/markdown";
import { choiceBody, errorCode, type ChoiceBody, type SurveyAnswer, type SurveyChoice, type SurveyError, type SurveyPage, type SurveyQuestion } from "./session";

export interface QuestionProps {
  question: SurveyQuestion; page: SurveyPage; errors: SurveyError[]; answer?: SurveyAnswer; onChange(answer: SurveyAnswer | null): void;
}
export const questionId = (id: number) => `survey-question-${id}`;

export function errorText(error: SurveyError, page: SurveyPage): string {
  if (page.conjoint) return t("BrvdvV");
  if (page.maxdiff) return t("soVhAf");
  const code = errorCode(error), question = page.questions?.questions?.find(({ id }) => id === error.question_id);
  if (code === "REQUIRED") return t(error.choice_id ? "vYs6bp" : error.row_id ? "LkpNt8" : "S0yew2");
  if (code === "TOO_LONG") return t("UvbGfF");
  if (code === "TOO_FEW" || code === "TOO_MANY") {
    if (question?.rank) return t("3ncMZW", { count: question.rank.rank_top ?? question.rank.choices?.length ?? 0 });
    const count = code === "TOO_FEW" ? question?.multi_choice?.min_selected : question?.multi_choice?.max_selected;
    if (count != null) return t(code === "TOO_FEW" ? "BE1zNg" : "WapWNF", { count });
  }
  return t("6vETgO");
}

export function QuestionFrame({ question, errors, page, hint, children }: Omit<QuestionProps, "answer" | "onChange"> & { hint?: string; children?: ReactNode }) {
  const id = questionId(question.id), own = errors.filter((error) => !error.row_id && !error.choice_id);
  return <div id={id} role="group" className="survey-question" tabIndex={-1} aria-labelledby={`${id}-label`} aria-invalid={errors.length > 0 || undefined}
    aria-describedby={own.length ? `${id}-error` : undefined}>
    <div className="survey-questionHeader">
      <Text id={`${id}-label`} variant="body-md/semibold" color="text-strong" className="survey-text"><span dir="auto"><Markdown nodes={parseEmbedTitle(question.text ?? "")} /></span>
        {question.required && <><span className="survey-required" aria-hidden>*</span><span className="hiddenVisually">{t("9bYdRi")}</span></>}</Text>
      {hint && <Text variant="body-sm/normal" color="text-muted">{hint}</Text>}
    </div>
    {children}
    {own.length > 0 && <Text id={`${id}-error`} variant="body-sm/medium" color="text-feedback-critical">{own.map((error) => errorText(error, page)).join(" ")}</Text>}
  </div>;
}

export function Radio({ name, label, checked, hideLabel, onChange }: { name: string; label: string; checked: boolean; hideLabel?: boolean; onChange(): void }) {
  return <label className={hideLabel ? "survey-tableRadio" : "survey-radio"}>
    <input type="radio" className="hiddenVisually" name={name} checked={checked} onChange={onChange} /><RadioIndicator selected={checked} standalone />
    <span dir="auto" className={hideLabel ? "hiddenVisually" : undefined}>{label}</span>
  </label>;
}

function CountedInput(props: TextInputProps) {
  const { maxLength, value = "" } = props;
  if (maxLength == null) return <TextInput {...props} />;
  const remainingCharacters = maxLength - value.length;
  return <div><TextInput {...props} /><Text variant="body-xs/normal" color="text-muted" className="survey-count" role="status"
    aria-label={t(remainingCharacters > 0 ? "fR1cof" : "c2Jqed", { remainingCharacters })}>{remainingCharacters}</Text></div>;
}

function Dropdown({ label, choices, value, onChange }: { label: string; choices: readonly SurveyChoice[]; value: string | null; onChange(value: string): void }) {
  const options = choices.map(({ id, text }) => ({ value: String(id), label: text ?? "" })), placeholder = t("1vr4Lp");
  if (options.length < 15) return <Select aria-label={label} placeholder={placeholder} options={options} value={value} onChange={onChange} />;
  return <SearchableSelect label={label} placeholder={placeholder} value={value ?? ""} text={options.find((option) => option.value === value)?.label ?? ""}
    options={(query) => options.filter((option) => option.label.toLowerCase().includes(query.trim().toLowerCase()))} onChange={onChange} />;
}

function multipleHint({ min_selected: min, max_selected: max }: ChoiceBody) {
  if (min != null && max != null && min !== max) return t("C2Yx8b", { min, max });
  if (min != null) return t("i+lSRa", { count: min });
  return max == null ? undefined : t("CYgHSQ", { count: max });
}

function toggled(choices: readonly SurveyChoice[], picked: number[], choice: SurveyChoice, on: boolean) {
  if (!on) return picked.filter((id) => id !== choice.id);
  if (choice.exclusive) return [choice.id];
  return [...picked.filter((id) => !choices.find((other) => other.id === id)?.exclusive), choice.id];
}

export function ChoiceQuestion(props: QuestionProps) {
  const { question, answer, errors, page, onChange } = props, body = choiceBody(question) ?? {};
  const choices = body.choices ?? [], picked = answer?.choices?.choice_ids ?? [], texts = answer?.choices?.text_by_choice_id ?? {};
  const save = (ids: number[], written = texts) => onChange(ids.length ? { choices: { question_id: question.id, choice_ids: ids,
    text_by_choice_id: Object.fromEntries(Object.entries(written).filter(([id, text]) => text && ids.includes(Number(id)))) } } : null);
  function extra(choice: SurveyChoice) {
    if (!choice.allow_text || !picked.includes(choice.id)) return null;
    const error = errors.find(({ choice_id, row_id }) => !row_id && choice_id === choice.id), label = t("Q2yZXD", { choice: choice.text ?? "" });
    return <div className={question.dropdown ? undefined : "survey-choiceText"}><CountedInput label={question.dropdown ? label : undefined} aria-label={question.dropdown ? undefined : label} value={texts[choice.id] ?? ""}
      onChange={(text) => save(picked, { ...texts, [choice.id]: text })} maxLength={choice.text_max_length} error={error && errorText(error, page)} dir="auto" /></div>;
  }
  if (question.dropdown) return <QuestionFrame {...props}>
    <Dropdown label={question.text ?? ""} choices={choices} value={picked.length ? String(picked[0]) : null} onChange={(id) => save([Number(id)])} />
    {choices.map((choice) => <Fragment key={choice.id}>{extra(choice)}</Fragment>)}
  </QuestionFrame>;
  if (question.single_choice) return <QuestionFrame {...props}>
    <div role="radiogroup" aria-labelledby={`${questionId(question.id)}-label`} className="survey-radios">{choices.map((choice) => <div key={choice.id} className="survey-choice">
      <Radio name={questionId(question.id)} label={choice.text ?? ""} checked={picked[0] === choice.id} onChange={() => save([choice.id])} />{extra(choice)}</div>)}</div>
  </QuestionFrame>;
  const full = body.max_selected != null && picked.filter((id) => !choices.find((choice) => choice.id === id)?.exclusive).length >= body.max_selected;
  return <QuestionFrame {...props} hint={multipleHint(body)}><div className="survey-checkboxes">{choices.map((choice) => {
    const on = picked.includes(choice.id);
    return <div key={choice.id} className="survey-choice"><Checkbox checked={on} disabled={!on && full && !choice.exclusive}
      onChange={(checked) => save(toggled(choices, picked, choice, checked))}><span dir="auto">{choice.text}</span></Checkbox>{extra(choice)}</div>;
  })}</div></QuestionFrame>;
}

export function WrittenQuestion(props: QuestionProps) {
  const { question, answer, onChange } = props, { multiline, max_length: maxLength } = question.free_text ?? {};
  const field = { "aria-labelledby": `${questionId(question.id)}-label`, value: answer?.text?.text ?? "", maxLength, dir: "auto" as const,
    onChange: (text: string) => onChange(text ? { text: { question_id: question.id, text } } : null) };
  return <QuestionFrame {...props}>{multiline ? <TextArea {...field} autosize rows={4} showCharacterCount={maxLength != null} /> : <CountedInput {...field} />}</QuestionFrame>;
}

export function Pill({ id, name, checked, label, describedBy, onChange }: { id: string; name: string; checked: boolean; label: ReactNode; describedBy?: string; onChange(): void }) {
  return <div className="survey-pill"><input id={id} type="radio" name={name} checked={checked} aria-describedby={describedBy} onChange={onChange} />
    <label htmlFor={id}><Text variant="body-md/medium" color="none">{label}</Text></label></div>;
}

export function ScaleQuestion(props: QuestionProps) {
  const { question, answer, onChange } = props, { min_value: min = 0, max_value: max = 0, min_label, max_label } = question.scale ?? {};
  const name = `${questionId(question.id)}-scale`, chosen = answer?.number && (answer.number.value ?? 0);
  return <QuestionFrame {...props}><div className="survey-scaleContainer"><div className="survey-scale">
    <div className="survey-points" role="radiogroup" aria-labelledby={`${questionId(question.id)}-label`}>{Array.from({ length: Math.max(0, max - min + 1) }, (_, index) => min + index).map((value) =>
      <Pill key={value} id={`${name}-${value}`} name={name} checked={chosen === value} label={value} onChange={() => onChange({ number: { question_id: question.id, value } })}
        describedBy={value === min && min_label ? `${name}-min` : value === max && max_label ? `${name}-max` : undefined} />)}</div>
    {(min_label || max_label) && <div className="survey-scaleLabels"><Text id={`${name}-min`} variant="body-xs/normal" color="text-muted" dir="auto">{min_label}</Text>
      <Text id={`${name}-max`} variant="body-xs/normal" color="text-muted" dir="auto">{max_label}</Text></div>}
  </div></div></QuestionFrame>;
}

export function MatrixQuestion(props: QuestionProps) {
  const { question, answer, errors, page, onChange } = props, { rows = [], scale = [] } = question.matrix ?? {}, chosen = answer?.matrix?.rows ?? [];
  function pick(row_id: number, choice_id: number) {
    onChange({ matrix: { question_id: question.id, rows: rows.flatMap(({ id }) => id === row_id ? [{ row_id, choice_id }] : chosen.filter((row) => row.row_id === id)) } });
  }
  return <QuestionFrame {...props}><div className="survey-tableWrap scroller-base scroller-thin"><table className="survey-table">
    <thead><tr><td />{scale.map(({ id, text }) => <th key={id} scope="col" dir="auto">{text}</th>)}</tr></thead>
    <tbody>{rows.map((row) => {
      const name = `${questionId(question.id)}-row-${row.id}`, error = errors.find(({ row_id }) => row_id === row.id);
      return <tr key={row.id} role="radiogroup" aria-labelledby={name} aria-describedby={error && `${name}-error`} data-error={!!error || undefined}>
        <th scope="row" id={name}><span dir="auto">{row.text}</span>{error && <Text id={`${name}-error`} variant="body-xs/medium" color="text-feedback-critical">{errorText(error, page)}</Text>}</th>
        {scale.map((column) => <td key={column.id}><Radio hideLabel name={name} label={t("fwbD3G", { row: row.text ?? "", column: column.text ?? "" })}
          checked={chosen.some((item) => item.row_id === row.id && item.choice_id === column.id)} onChange={() => pick(row.id, column.id)} /></td>)}
      </tr>;
    })}</tbody>
  </table></div></QuestionFrame>;
}
