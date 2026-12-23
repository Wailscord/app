import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { Button, Checkbox, ConfirmModal, Field, Heading, Modal, Text, TextInput, cx, useFieldIds } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, CirclePlusIcon, DragIcon, TrashIcon } from "@/icons";
import { DROPDOWN_AT, MAX_ANSWERS, MAX_PREJOIN, MAX_PROMPTS, QUESTION_LENGTH, answerError, moveQuestion, newQuestion,
  type ServerPrompt } from "@/stores/actions/serverOnboardingPrompts";
import { minimumChannels, type PromptChannels } from "@/stores/actions/serverOnboardingPromptsChannels";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import type { PromptEditorProps } from "./ServerOnboardingPrompts";
import ServerOnboardingPromptsAnswer, { answerEmoji } from "./ServerOnboardingPromptsAnswer";

interface Reorder {
  handle(index: number): {
    draggable: boolean;
    onDragStart(event: DragEvent): void;
    onDragEnd(): void;
    onKeyDown(event: KeyboardEvent): void;
  };
  target(index: number): {
    "data-drop"?: string;
    onDragOver(event: DragEvent): void;
    onDragLeave(event: DragEvent): void;
    onDrop(event: DragEvent): void;
  };
}

function useReorder(busy: boolean, move: (from: number, to: number) => void): Reorder {
  const source = useRef<number | null>(null);
  const [hover, setHover] = useState<number>();
  function clear() {
    source.current = null;
    setHover(undefined);
  }
  return {
    handle: (index) => ({
      draggable: !busy,
      onDragStart(event) {
        event.stopPropagation();
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", String(index));
        source.current = index;
      },
      onDragEnd: clear,
      onKeyDown(event) {
        if (busy || !event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        move(index, index + (event.key === "ArrowUp" ? -1 : 1));
      },
    }),
    target: (index) => ({
      "data-drop": hover === index && source.current != null && index !== source.current ? index < source.current ? "before" : "after" : undefined,
      onDragOver(event) {
        if (busy || source.current == null) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        if (index !== hover) setHover(index);
      },
      onDragLeave(event) {
        if (index === hover && !event.currentTarget.contains(event.relatedTarget as Node | null)) setHover(undefined);
      },
      onDrop(event) {
        const from = source.current;
        if (from == null) return;
        event.preventDefault();
        event.stopPropagation();
        clear();
        if (!busy && index !== from) move(from, index);
      },
    }),
  };
}

function QuestionExamples({ busy, useExample }: { busy: boolean; useExample(title: string): void }) {
  return <div className="obPromptExamples">
    <Text variant="body-xs/normal" color="text-muted">{t("ECnSLl")}</Text>
    {(["7GZMJa", "nItydm", "evuYbq", "XWRuOp"] as const).map((key) => <button key={key} type="button" disabled={busy}
      className="body-xs/normal" onClick={() => useExample(t(key))}>{t(key)}</button>)}
  </div>;
}

interface CardProps {
  guild: Guild;
  channels: PromptChannels;
  defaults: Set<string>;
  busy: boolean;
  advanced: boolean;
  prompt: ServerPrompt;
  prompts: ServerPrompt[];
  index: number;
  drag: Reorder;
  change(next: ServerPrompt): void;
  remove(): void;
}

function QuestionCard({ guild, channels, defaults, busy, advanced, prompt, prompts, index, drag, change, remove }: CardProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [showExamples, setShowExamples] = useState(!prompt.title);
  const [touched, setTouched] = useState(false);
  const [editing, setEditing] = useState<number>();
  const [threshold, setThreshold] = useState(false);
  const ids = useFieldIds();
  const { options } = prompt;
  const answerDrag = useReorder(busy, (from, to) => {
    if (!options[from] || !options[to]) return;
    const next = options.slice();
    next.splice(from, 1);
    next.splice(to, 0, options[from]);
    update({ options: next });
  });
  const question = t("yjS3zs", { index: index + 1 });
  const dragIndex = index + (prompt.in_onboarding ? 0 : 1);
  const Caret = collapsed ? ChevronSmallDownIcon : ChevronSmallUpIcon;
  const errors = options.map((answer) => answerError(guild, channels, prompts, prompt, answer));
  const invalid = touched && !options.length ? t("64tF+W") : errors.find(Boolean);
  const count = advanced && prompt.required ? minimumChannels(channels, defaults, [prompt]).fromQuestions : 0;
  const editingAnswer = editing == null ? undefined : options[editing];
  function update(patch: Partial<ServerPrompt>) {
    if (busy) return;
    setTouched(true);
    if (patch.title) setShowExamples(false);
    change({ ...prompt, ...patch });
  }
  return <section className="obPromptCard" role="group" aria-label={question} {...drag.target(dragIndex)}>
    <span role="button" className="obPromptHandle" tabIndex={busy ? -1 : 0} aria-label={question}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" {...drag.handle(dragIndex)}><DragIcon size="xs" /></span>
    <button className="obPromptCollapse" type="button" aria-label={question} aria-expanded={!collapsed}
      disabled={busy} onClick={() => setCollapsed(!collapsed)}><Caret size="xs" /></button>
    {collapsed ? <>
      <Text variant="body-xs/semibold" color="text-muted">{question}</Text>
      <Text variant="body-lg/semibold">{prompt.title}</Text>
    </> : <div className="obPromptForm">
      <TextInput label={question} value={prompt.title} onChange={(title) => update({ title })} placeholder={t("QMCuCo")}
        disabled={busy} maxLength={QUESTION_LENGTH} error={touched && !prompt.title.trim() ? t("h8Hg1T") : undefined} />
      {showExamples && <QuestionExamples busy={busy} useExample={(title) => update({ title })} />}
      <Field ids={ids} label={t(options.length >= DROPDOWN_AT ? "AbvhZD" : "b7VxYX", { count: options.length, total: MAX_ANSWERS })} error={invalid}>
        <div role="group" id={ids.controlId} aria-labelledby={ids.labelId} className="obPromptAnswers">
          {options.map((answer, i) => {
            const image = answerEmoji(guild, answer.emoji);
            const missing = !image && (answer.emoji?.id || answer.emoji?.name);
            return <button type="button" key={answer.id} disabled={busy} className={cx("obPromptAnswer", (errors[i] || missing) && "invalid")}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" {...answerDrag.target(i)} {...answerDrag.handle(i)} onClick={() => setEditing(i)}>
              <DragIcon size="xs" className="obPromptGrip" />
              <span className="obPromptImage">{image && <AccessoryEmoji emoji={image} size={24} />}</span>
              <span className="obPromptAnswerCopy">
                <Text tag="span" variant="body-md/medium" color="text-strong" lineClamp={1}>{answer.title}</Text>
                {answer.description && <Text tag="span" variant="body-xs/normal" lineClamp={2}>{answer.description}</Text>}
                {missing && <Text tag="span" variant="body-xs/medium" color="text-feedback-critical">{t("61wfmh")}</Text>}
              </span>
            </button>;
          })}
          {options.length < MAX_ANSWERS && <button className="obPromptAnswer add" type="button" disabled={busy}
            onClick={() => options.length + 1 === DROPDOWN_AT ? setThreshold(true) : setEditing(options.length)}>
            <CirclePlusIcon size="md" /><Text tag="span" variant="body-md/medium" color="text-strong">{t("Ty3lgp")}</Text>
          </button>}
        </div>
      </Field>
    </div>}
    <div className="obPromptControls">
      {!collapsed && <>
        <Checkbox checked={!prompt.single_select} disabled={busy} onChange={(multiple) => update({ single_select: !multiple })}>{t("uCebZa")}</Checkbox>
        {prompt.in_onboarding && <Checkbox checked={prompt.required} disabled={busy} onChange={(required) => update({ required })}>
          {advanced ? t("0re8T6", { count }) : t("Ur8Vrt")}
        </Checkbox>}
      </>}
      <Button variant="icon-only" className="obPromptDelete" size="small" icon={TrashIcon} aria-label={t("Ku+86R")}
        title={t("Ku+86R")} disabled={busy} onClick={remove} />
    </div>
    {threshold && !busy && <ConfirmModal title={t("TggC7k")} confirmText={t("BddRzS")} cancelText={t("ETE/oC")}
      onClose={() => setThreshold(false)} onConfirm={() => setEditing(options.length)}>{t("kPQKai", { thresholdCount: DROPDOWN_AT })}</ConfirmModal>}
    {editing != null && <ServerOnboardingPromptsAnswer guild={guild} index={index} channels={channels} busy={busy} prompt={prompt} prompts={prompts}
      answer={editingAnswer} close={() => setEditing(undefined)} save={(answer) => update({ options: editingAnswer ? options.with(editing, answer) : [...options, answer] })}
      remove={() => update({ options: options.toSpliced(editing, 1) })} />}
  </section>;
}

interface QuestionsProps extends PromptEditorProps {
  channels: PromptChannels;
  defaults: Set<string>;
}

export default function ServerOnboardingPromptsQuestions({ guild, value, page, change, busy, channels, defaults }: QuestionsProps) {
  const [limit, setLimit] = useState(false);
  const advanced = value.mode === 1;
  const [suggestion, setSuggestion] = useState(() => !advanced && !value.prompts.length ? newQuestion(true, true) : null);
  const prompts = !advanced && !value.prompts.length && suggestion ? [suggestion] : value.prompts;
  const pre = prompts.filter((p) => p.in_onboarding), post = prompts.filter((p) => !p.in_onboarding);
  const drag = useReorder(busy, (from, to) => {
    if (advanced && (to === pre.length || (from < pre.length) !== (to < pre.length))) return;
    const result = moveQuestion(prompts, from, to);
    if (!result) setLimit(true);
    else if (result !== prompts) commit(result);
  });
  function commit(next: ServerPrompt[]) {
    if (busy) return;
    setSuggestion(null);
    change({ ...value, prompts: next });
  }
  function add(prejoin: boolean) {
    if (value.prompts.length >= MAX_PROMPTS || prejoin && pre.length >= MAX_PREJOIN) return null;
    return <button disabled={busy} className="obPromptAdd" type="button" onClick={() => commit([...value.prompts, newQuestion(prejoin)])}>
      <CirclePlusIcon size="custom" width={20} height={20} /><Text tag="span" variant="body-md/medium" color="text-brand">{t("ujFquz")}</Text>
    </button>;
  }
  function card(prompt: ServerPrompt, i: number) {
    return <QuestionCard key={prompt.id} guild={guild} channels={channels} defaults={defaults} busy={busy} advanced={advanced && page === "channels"}
      prompt={prompt} prompts={prompts} index={prompt.in_onboarding ? i : pre.length + i} drag={drag}
      change={(next) => commit(prompts.map((item) => item === prompt ? next : item))} remove={() => commit(prompts.filter((item) => item !== prompt))} />;
  }
  return <div className="obPromptList">
    {!advanced && <div>
      <Heading variant="heading-sm/semibold">{t("24Qm4M")}</Heading>
      <Text variant="body-sm/normal">{t("QvCcYe")}</Text>
    </div>}
    {(!advanced || page === "channels") && pre.map(card)}
    <div className="obPromptSeparator" {...drag.target(pre.length)}>
      {(!advanced || page === "channels") && add(true)}
      {page === "questions" && <>
        <hr />
        <Heading variant="heading-sm/semibold">{t("tjrGcb")}</Heading>
        <Text variant="body-sm/normal">{t("XFa6Q8")}</Text>
      </>}
    </div>
    {page === "questions" && <>{post.map(card)}{add(false)}</>}
    {limit && <Modal title={t("Cxtq5x")} size="small" onClose={() => setLimit(false)}
      footer={<Button disabled={busy} onClick={() => setLimit(false)}>{t("BddRzS")}</Button>}>
      <Text>{t("pkbZ+U", { numQuestions: MAX_PREJOIN })}</Text>
    </Modal>}
  </div>;
}
