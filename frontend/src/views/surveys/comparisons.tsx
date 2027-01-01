import { useState } from "react";
import { RadioGroup, Text } from "@/components/common";
import { getLocale, t } from "@/i18n";
import { proxied } from "@/platform/native";
import { Pill, Radio } from "./fields";
import type { ConjointBody, ConjointFeature, ConjointLevel, MaxDiffAnchor, MaxDiffBody, SurveyAnswer } from "./session";

const Title = ({ children }: { children?: string }) => children ? <Text variant="body-md/semibold" color="text-strong" className="survey-text" dir="auto">{children}</Text> : null;

function Level({ feature, level }: { feature: ConjointFeature; level?: ConjointLevel }) {
  if (!level) return null;
  return <>{level.image_url && <img src={proxied(level.image_url)} alt={level.image_alt_text ?? ""} />}
    <span dir="auto">{level.price != null && feature.price_currency ? level.price.toLocaleString(getLocale(), { style: "currency", currency: feature.price_currency }) : level.text}</span></>;
}

export function Conjoint({ pageId, body, answer, onChange }: { pageId: number; body: ConjointBody; answer?: SurveyAnswer; onChange(answer: SurveyAnswer | null): void }) {
  const { features = [], tasks = [], include_none_option: none } = body;
  const [draft, setDraft] = useState<(number | undefined)[]>([]);
  const picks = answer?.conjoint?.chosen_concept_indexes ?? draft;
  function pick(task: number, concept: number) {
    const next = tasks.map((_, index) => index === task ? concept : picks[index]), chosen = next.filter((value) => value != null);
    setDraft(next);
    onChange(chosen.length === tasks.length ? { conjoint: { page_id: pageId, chosen_concept_indexes: chosen } } : null);
  }
  return <div className="survey-pageQuestion"><Title>{body.text}</Title><div className="survey-tasks">{tasks.map(({ concepts = [] }, task) => {
    const name = `survey-task-${pageId}-${task}`;
    return <div key={task} className="survey-task" role="radiogroup" aria-labelledby={name}>
      <Text id={name} variant="body-sm/semibold" color="text-muted">{t("2Nmx89", { current: task + 1, total: tasks.length })}</Text>
      <div className="survey-concepts">{concepts.map((concept, index) => <div key={index} className="survey-concept">
        <input id={`${name}-${index}`} type="radio" name={name} checked={picks[task] === index} aria-label={t("mRwiYF", { label: concept.label ?? "" })} onChange={() => pick(task, index)} />
        <label htmlFor={`${name}-${index}`}><Text variant="body-md/semibold" color="text-strong" dir="auto">{concept.label}</Text>
          {features.map((feature, position) => <div key={feature.id}><Text variant="body-xs/normal" color="text-muted" dir="auto">{feature.label}</Text><Level feature={feature} level={concept.levels?.[position]} /></div>)}</label>
      </div>)}</div>
      {none && <Pill id={`${name}-none`} name={name} checked={picks[task] === -1} label={t("WwU3lH")} onChange={() => pick(task, -1)} />}
    </div>;
  })}</div></div>;
}

const anchors: [MaxDiffAnchor, "3XYsdu" | "LRkHAo" | "EcbOOg"][] = [["MAX_DIFF_ANCHOR_ALL", "3XYsdu"], ["MAX_DIFF_ANCHOR_SOME", "LRkHAo"], ["MAX_DIFF_ANCHOR_NONE", "EcbOOg"]];

export function MaxDiff({ pageId, body, answer, onChange }: { pageId: number; body: MaxDiffBody; answer?: SurveyAnswer; onChange(answer: SurveyAnswer): void }) {
  const { sets = [], most_label: most = "", least_label: least = "", anchor_question_text: question } = body, anchor = answer?.maxdiff?.anchor;
  const picks = sets.map((_, index) => ({ most_item_id: 0, least_item_id: 0, ...answer?.maxdiff?.picks_per_set?.[index] }));
  const save = (next: typeof picks, choice = anchor) => onChange({ maxdiff: { page_id: pageId, picks_per_set: next, ...(choice && { anchor: choice }) } });
  function pick(set: number, side: "most_item_id" | "least_item_id", id: number) {
    const other = side === "most_item_id" ? "least_item_id" : "most_item_id";
    save(picks.map((current, index) => index === set ? { ...current, [side]: id, [other]: current[other] === id ? 0 : current[other] } : current));
  }
  return <div className="survey-pageQuestion"><Title>{body.text}</Title><div className="survey-tasks">
    {sets.map(({ items = [] }, set) => {
      const name = `survey-set-${pageId}-${set}`;
      return <section key={set} className="survey-task" aria-labelledby={name}>
        <Text id={name} variant="body-sm/semibold" color="text-muted" className={sets.length > 1 ? undefined : "hiddenVisually"}>{t("NcfvIH", { current: set + 1, total: sets.length })}</Text>
        <div className="survey-tableWrap scroller-base scroller-thin"><table className="survey-table">
          <thead><tr><th scope="col" dir="auto">{most}</th><td /><th scope="col" dir="auto">{least}</th></tr></thead>
          <tbody>{items.map(({ id, text = "" }) => <tr key={id}>
            <td><Radio hideLabel name={`${name}-most`} checked={picks[set].most_item_id === id} label={t("udbN7p", { side: most, item: text })} onChange={() => pick(set, "most_item_id", id)} /></td>
            <th scope="row" dir="auto">{text}</th>
            <td><Radio hideLabel name={`${name}-least`} checked={picks[set].least_item_id === id} label={t("udbN7p", { side: least, item: text })} onChange={() => pick(set, "least_item_id", id)} /></td>
          </tr>)}</tbody></table></div>
      </section>;
    })}
    {question && <section className="survey-task"><Title>{question}</Title>
      <RadioGroup className="survey-anchors" aria-label={question} value={anchor ?? null} options={anchors.map(([value, label]) => ({ value, label: t(label) }))} onChange={(value) => save(picks, value)} /></section>}
  </div></div>;
}
