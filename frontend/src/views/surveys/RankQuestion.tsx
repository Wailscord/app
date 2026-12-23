import { useState, type DragEvent } from "react";
import { Button, Text, Tooltip } from "@/components/common";
import { ArrowSmallDownIcon, ArrowSmallUpIcon, DragIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { QuestionFrame, type QuestionProps } from "./fields";
import type { SurveyOption } from "./session";

const moved = (ids: number[], id: number, to?: number) => {
  const rest = ids.filter((other) => other !== id);
  rest.splice(to ?? rest.length, 0, id);
  return rest;
};

function Step({ icon, label, disabled, onClick }: { icon: typeof XSmallIcon; label: string; disabled?: boolean; onClick(): void }) {
  return <Tooltip text={label}><Button size="small" variant="icon-only" icon={icon} aria-label={label} disabled={disabled} onClick={onClick} /></Tooltip>;
}

export function RankQuestion(props: QuestionProps) {
  const { question, answer, onChange } = props, { choices = [], rank_top: top } = question.rank ?? {};
  const ranked = answer?.ranked?.ranked_choice_ids ?? [], limit = top ?? choices.length, full = ranked.length >= limit;
  const [dragged, drag] = useState<number>();
  const [over, setOver] = useState<number>();
  const save = (ids: number[]) => onChange(ids.length ? { ranked: { question_id: question.id, ranked_choice_ids: ids } } : null);
  const inside = dragged != null && ranked.includes(dragged), refused = dragged != null && !inside && full;
  const stop = () => { drag(undefined); setOver(undefined); };
  function drop(event: DragEvent, to?: number) {
    if (dragged == null) return;
    event.preventDefault();
    event.stopPropagation();
    if (!refused) save(moved(ranked, dragged, to));
    stop();
  }
  const source = (id: number) => ({ draggable: true, "data-dragging": dragged === id || undefined, onDragEnd: stop, onDragStart: (event: DragEvent) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-survey-choice", String(id));
    drag(id);
  } });
  const allow = (event: DragEvent) => { if (dragged != null) event.preventDefault(); };
  const rows = ranked.flatMap((id) => choices.find((choice) => choice.id === id) ?? []), rest = choices.filter(({ id }) => !ranked.includes(id));
  const row = (choice: SurveyOption, index: number) => {
    const text = choice.text ?? "";
    return <li key={choice.id} {...source(choice.id)} data-over={over === index && dragged !== choice.id || undefined} onDragOver={(event) => { allow(event); setOver(index); }} onDrop={(event) => drop(event, index)}>
      <DragIcon size="xs" color="currentColor" aria-hidden /><Text variant="body-md/semibold" color="text-strong" aria-hidden>{index + 1}</Text><span dir="auto">{text}</span>
      <Step icon={ArrowSmallUpIcon} label={t("hTrL89", { choice: text })} disabled={index === 0} onClick={() => save(moved(ranked, choice.id, index - 1))} />
      <Step icon={ArrowSmallDownIcon} label={t("y6C60S", { choice: text })} disabled={index === rows.length - 1} onClick={() => save(moved(ranked, choice.id, index + 1))} />
      <Step icon={XSmallIcon} label={t("69lK34", { choice: text })} onClick={() => save(ranked.filter((id) => id !== choice.id))} />
    </li>;
  };
  return <QuestionFrame {...props} hint={top != null ? t("h9Bg0P", { count: limit }) : t("PmTEw/")}>
    <div className="survey-zone" data-active={dragged != null && !inside && !full || undefined} data-refused={refused || undefined} onDragOver={allow} onDrop={drop}>
      <Text variant="body-sm/semibold">{t("kS/htE")}</Text>
      {rows.length ? <ol className="survey-rank">{rows.map(row)}</ol> : <Text variant="body-sm/normal" color="text-muted">{t("4VVMQ4")}</Text>}
      {refused && <Text role="status" variant="body-sm/medium" color="text-feedback-critical">{t("ZlHvgh")}</Text>}
    </div>
    {(rest.length > 0 || inside) && <div className="survey-zone" data-active={inside || undefined} onDragOver={allow}
      onDrop={(event) => { event.preventDefault(); if (inside) save(ranked.filter((id) => id !== dragged)); stop(); }}>
      <Text variant="body-sm/semibold">{t("+WjZ1W")}</Text>
      {rest.length ? <ul className="survey-rank">{rest.map((choice) => <li key={choice.id} {...source(choice.id)}>
        <DragIcon size="xs" color="currentColor" aria-hidden /><span dir="auto">{choice.text}</span>
        <Button size="small" disabled={full} aria-label={t("mDRZoH", { choice: choice.text ?? "" })} onClick={() => save([...ranked, choice.id])}>{t("ShDjDb")}</Button></li>)}</ul>
        : <Text variant="body-sm/normal" color="text-muted">{t("fD9jT0")}</Text>}
    </div>}
  </QuestionFrame>;
}
