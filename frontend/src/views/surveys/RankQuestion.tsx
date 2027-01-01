import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { Button, Text, Tooltip } from "@/components/common";
import { useKeyboardDrag } from "@/components/common/keyboardDrag";
import { ArrowSmallDownIcon, ArrowSmallUpIcon, DragIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { QuestionFrame, questionId, type QuestionProps } from "./fields";
import type { SurveyOption } from "./session";

type Target = number | "end" | "remove";

const moved = (ids: number[], id: number, to?: number) => {
  const rest = ids.filter((other) => other !== id);
  rest.splice(to ?? rest.length, 0, id);
  return rest;
};

function Step({ icon, label, disabled, onClick }: { icon: typeof XSmallIcon; label: string; disabled?: boolean; onClick(): void }) {
  return <Tooltip text={label}><Button size="small" variant="secondary" icon={icon} aria-label={label} disabled={disabled} onClick={onClick} /></Tooltip>;
}

const readTarget = (value = ""): Target => value === "end" || value === "remove" ? value : Number(value);

function useRankDrag(ranked: number[], full: boolean, names: Map<number, string>, save: (ids: number[]) => void) {
  const [dragged, setDragged] = useState<number>(), [over, setOver] = useState<Target>();
  const held = useRef<number>(undefined), inside = dragged != null && ranked.includes(dragged);
  const allowed = (id: number, target: Target) => ranked.includes(id) || !full && target !== "remove";
  function stop() { held.current = undefined; setDragged(undefined); setOver(undefined); }
  function apply(id: number, target: Target) {
    if (!allowed(id, target)) return;
    save(target === "remove" ? ranked.filter((other) => other !== id) : moved(ranked, id, target === "end" ? undefined : target));
  }
  const onKeyDown = useKeyboardDrag<Target>({
    begin(focused) {
      const handle = focused.closest<HTMLElement>("[data-rank-handle]"), id = Number(handle?.dataset.rankHandle), from = ranked.indexOf(id);
      if (!handle) return;
      const stops = [...handle.closest("[data-ranking]")?.querySelectorAll<HTMLElement>("[data-rank-target]") ?? []].flatMap((element) => {
        const drop = readTarget(element.dataset.rankTarget);
        if (!allowed(id, drop) || drop === from || drop === "end" && ranked.length > 0 && from >= 0) return [];
        return [{ element, drop, name: typeof drop === "number" ? names.get(ranked[drop]) ?? "" : t(drop === "end" ? "kS/htE" : "+WjZ1W") }];
      });
      const order = (drop: Target) => drop === "end" ? ranked.length : drop === "remove" ? ranked.length + 1 : drop;
      stops.sort((a, b) => order(a.drop) - order(b.drop));
      held.current = id;
      setDragged(id);
      return { name: names.get(id) ?? "", stops, index: from < 0 ? stops.length : stops.filter(({ drop }) => order(drop) < from).length };
    },
    highlight(target) { setOver(target); if (target === undefined) setDragged(undefined); },
    drop(target) { if (held.current != null) apply(held.current, target); stop(); },
  });
  const zone = (target: Target) => ({
    "data-rank-target": target,
    onDragOver(event: DragEvent) {
      if (dragged == null) return;
      event.stopPropagation();
      setOver(target);
      if (allowed(dragged, target)) event.preventDefault();
    },
    onDragLeave(event: DragEvent) { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(undefined); },
    onDrop(event: DragEvent) {
      if (dragged == null) return;
      event.preventDefault();
      event.stopPropagation();
      apply(dragged, target);
      stop();
    },
  });
  const grip = (id: number) => ({ draggable: true, "data-rank-handle": id, onKeyDown, onDragEnd: stop, onDragStart(event: DragEvent) {
    const row = event.currentTarget.closest("li"), rect = row?.getBoundingClientRect();
    if (row && rect) event.dataTransfer.setDragImage(row, event.clientX - rect.left, event.clientY - rect.top);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-survey-choice", String(id));
    setDragged(id);
  } });
  return { dragged, over, inside, zone, grip };
}

type RankDrag = ReturnType<typeof useRankDrag>;

function Handle({ drag, choice, hint }: { drag: RankDrag; choice: SurveyOption; hint: string }) {
  return <div className="survey-rankHandle" role="button" tabIndex={0} aria-roledescription={t("jruV65")} aria-label={t("ZEO+L0", { choice: choice.text ?? "" })}
    aria-describedby={hint} {...drag.grip(choice.id)}><DragIcon size="xs" color="currentColor" aria-hidden /></div>;
}

function RankedRow({ drag, choice, index, ranked, full, hint, save }: { drag: RankDrag; choice: SurveyOption; index: number; ranked: number[]; full: boolean; hint: string; save(ids: number[]): void }) {
  const { dragged, over, inside, zone } = drag, text = choice.text ?? "";
  const aimed = over === index && dragged != null && dragged !== choice.id && (inside || !full);
  return <li {...zone(index)} data-dragging={dragged === choice.id || undefined} data-drop={aimed ? inside && ranked.indexOf(dragged) < index ? "after" : "before" : undefined}>
    <Handle drag={drag} choice={choice} hint={hint} />
    <Text variant="body-md/semibold" color="text-strong" className="survey-rankPosition" aria-hidden>{index + 1}</Text>
    <span className="survey-rankLabel" dir="auto">{text}</span>
    <Step icon={ArrowSmallUpIcon} label={t("hTrL89", { choice: text })} disabled={index === 0} onClick={() => save(moved(ranked, choice.id, index - 1))} />
    <Step icon={ArrowSmallDownIcon} label={t("y6C60S", { choice: text })} disabled={index === ranked.length - 1} onClick={() => save(moved(ranked, choice.id, index + 1))} />
    <Step icon={XSmallIcon} label={t("69lK34", { choice: text })} onClick={() => save(ranked.filter((id) => id !== choice.id))} />
  </li>;
}

const Empty = ({ children }: { children: ReactNode }) => <Text variant="body-sm/normal" color="text-muted" className="survey-rankEmpty">{children}</Text>;

export function RankQuestion(props: QuestionProps) {
  const { question, answer, onChange } = props, { choices = [], rank_top: top } = question.rank ?? {};
  const ranked = answer?.ranked?.ranked_choice_ids ?? [], limit = top ?? choices.length, full = ranked.length >= limit, hint = `${questionId(question.id)}-drag`;
  const save = (ids: number[]) => onChange(ids.length ? { ranked: { question_id: question.id, ranked_choice_ids: ids } } : null);
  const drag = useRankDrag(ranked, full, new Map(choices.map(({ id, text }) => [id, text ?? ""])), save);
  const { dragged, over, inside, zone } = drag, adding = dragged != null && !inside, refused = adding && full && over !== undefined && over !== "remove";
  const rest = choices.filter(({ id }) => !ranked.includes(id));
  return <QuestionFrame {...props} hint={top != null ? t("h9Bg0P", { count: limit }) : t("PmTEw/")}>
    <div id={hint} className="hiddenVisually">{t("hARiEJ")}</div>
    <div className="survey-ranking" data-ranking>
      <div className="survey-zone" data-active={adding && !full || undefined} data-refused={refused || undefined} {...zone("end")}>
        <Text variant="body-sm/semibold" color="text-default">{t("kS/htE")}</Text>
        {ranked.length ? <ol className="survey-rank">{ranked.map((id, index) => {
          const choice = choices.find((item) => item.id === id);
          return choice && <RankedRow key={id} drag={drag} choice={choice} index={index} ranked={ranked} full={full} hint={hint} save={save} />;
        })}</ol> : <Empty>{t("4VVMQ4")}</Empty>}
        {refused && <Text role="status" variant="body-sm/medium" color="text-feedback-critical">{t("ZlHvgh")}</Text>}
      </div>
      {(rest.length > 0 || inside) && <div className="survey-zone" data-active={inside || undefined} {...zone("remove")}>
        <Text variant="body-sm/semibold" color="text-default">{t("+WjZ1W")}</Text>
        {rest.length ? <ul className="survey-rank">{rest.map((choice) => <li key={choice.id} data-dragging={dragged === choice.id || undefined}>
          <Handle drag={drag} choice={choice} hint={hint} /><span className="survey-rankLabel" dir="auto">{choice.text}</span>
          <Button size="small" disabled={full} aria-label={t("mDRZoH", { choice: choice.text ?? "" })} onClick={() => save([...ranked, choice.id])}>{t("ShDjDb")}</Button>
        </li>)}</ul> : <Empty>{t("fD9jT0")}</Empty>}
      </div>}
    </div>
  </QuestionFrame>;
}
