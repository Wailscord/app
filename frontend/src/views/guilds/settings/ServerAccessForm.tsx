import { useId, useRef, useState, type ReactNode } from "react";
import { Button, ConfirmModal, ContextMenu, Heading, Modal, Popout, Text, TextArea, TextInput } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import {
  BookCheckIcon, ChannelListIcon, ChevronLargeDownIcon, ChevronLargeUpIcon, CirclePlusIcon, CircleXIcon, DragIcon,
  ListBulletsIcon, PencilIcon, TextIcon, TrashIcon, WindowLaunchIcon,
} from "@/icons";
import type { ScreeningField } from "@/stores/actions/memberScreening";
import { cleanEntries, maxChoices, maxQuestions, maxRules } from "@/stores/actions/serverAccessPolicy";
import { GuildArt, GuildCounts } from "../Community";
import { Question } from "../MemberScreening";

interface ReorderProps<T> {
  items: T[];
  disabled?: boolean;
  onChange: (items: T[]) => void;
  children: (item: T, index: number) => ReactNode;
}

function Reorder<T>({ items, disabled, onChange, children }: ReorderProps<T>) {
  const type = `application/x-access-${useId().toLowerCase()}`;
  const [target, setTarget] = useState<number>();
  const source = useRef<number | null>(null);
  function move(from: number, to: number) {
    if (disabled || from === to) return;
    const next = items.slice();
    next.splice(from, 1);
    next.splice(to, 0, items[from]);
    onChange(next);
  }
  return items.map((item, index) => <div className="serverAccessRow" key={index} data-target={target === index || undefined}
    onDragOver={(event) => {
      if (source.current == null || !event.dataTransfer.types.includes(type)) return;
      event.preventDefault();
      setTarget(index);
    }} onDrop={(event) => {
      if (source.current == null || !event.dataTransfer.types.includes(type)) return;
      event.preventDefault();
      move(source.current, index);
      setTarget(undefined);
    }}>
    {!disabled && items.length > 1 && <div className="serverAccessDrag" draggable onDragStart={(event) => {
      source.current = index;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(type, String(index));
    }} onDragEnd={() => { source.current = null; setTarget(undefined); }}>
      <DragIcon size="xs" />
      <Button size="tiny" variant="icon-only" icon={ChevronLargeUpIcon} aria-label={t("4UBqwA")} disabled={!index} onClick={() => move(index, index - 1)} />
      <Button size="tiny" variant="icon-only" icon={ChevronLargeDownIcon} aria-label={t("b73Gwa")} disabled={index === items.length - 1} onClick={() => move(index, index + 1)} />
    </div>}
    {children(item, index)}
  </div>);
}

const ruleExamples = [["DXq2od", "XudkSq"], ["nSqTjM", "np91jA"], ["AtRxsO", "PNIDDJ"], ["0K5NJt", "HolIDy"]] as const;

interface EntriesProps {
  values: string[];
  change: (values: string[]) => void;
  choices?: boolean;
  disabled?: boolean;
}

export function AccessEntries({ values, change, disabled, choices }: EntriesProps) {
  const full = values.length >= (choices ? maxChoices : maxRules);
  const rows = useRef<HTMLDivElement>(null);
  function add(value = "") {
    const reuse = value && !values.at(-1);
    change(reuse ? values.with(-1, value) : [...values, value]);
    requestAnimationFrame(() => rows.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input,textarea")
      .item(reuse ? values.length - 1 : values.length)?.focus());
  }
  return <div className="serverAccessFields" ref={rows}>
    <Reorder items={values} onChange={change} disabled={disabled}>{(value, index) => {
      const placeholder = choices ? t("Ep/pbH", { index: index + 1 }) : t("BRkD41");
      const props = { value, placeholder, disabled, "aria-label": placeholder, onChange: (next: string) => change(values.with(index, next)) };
      return <>
        <div className="serverAccessGrow">{choices ? <TextInput {...props} maxLength={150} /> : <TextArea {...props} rows={1} autosize maxLength={300} />}</div>
        <Button size="small" variant="icon-only" icon={CircleXIcon} disabled={disabled} aria-label={t("VkKicb")}
          onClick={() => change(values.length === 1 ? [""] : values.toSpliced(index, 1))} />
      </>;
    }}</Reorder>
    {!full && <Button variant="link" size="small" icon={CirclePlusIcon} disabled={disabled} onClick={() => add()}>{t(choices ? "sVfx9r" : "Cq5JuR")}</Button>}
    {!choices && <>
      <Text variant="body-xs/semibold" color="text-muted">{t("XHWj8W")}</Text>
      <div className="serverAccessPills" title={full ? t("tU718E", { number: maxRules }) : undefined}>{ruleExamples.map(([key, text]) =>
        <Button size="tiny" variant="secondary" key={key} disabled={disabled || full} onClick={() => add(t(text))}>{t(key)}</Button>)}</div>
    </>}
  </div>;
}

const types = [
  { id: "TEXT_INPUT", icon: TextIcon, key: "w6Q9wz" }, { id: "PARAGRAPH", icon: ChannelListIcon, key: "gG0JBN" },
  { id: "MULTIPLE_CHOICE", icon: ListBulletsIcon, key: "ooKh3m" }, { id: "TERMS", icon: BookCheckIcon, key: "3pz9t3" },
] as const;
const examples = ["EOwiEk", "jqrNDh", "I5q8vp"] as const;

function QuestionEditor({ field, save, close }: { field: ScreeningField; save: (field: ScreeningField) => void; close: () => void }) {
  const [text, setText] = useState(field.label);
  const [values, setValues] = useState(field.choices ?? field.values ?? [""]);
  const [error, setError] = useState("");
  const { field_type } = field;
  const terms = field_type === "TERMS", choices = field_type === "MULTIPLE_CHOICE";
  const type = types.find((type) => type.id === field_type);
  if (!type) return null;
  function submit() {
    const label = terms ? t("9suSIA") : text.trim();
    if (!label) return setError(t("G+TI44"));
    const entries = cleanEntries(values);
    if (terms && !entries.length) return setError(t("TCHkcd"));
    if (choices && entries.length < 2) return setError(t("jZoHgI"));
    save({ field_type, label, required: field.required, ...(terms ? { values: entries } : choices ? { choices: entries } : {}) });
    close();
  }
  return <Modal title={t(type.key)} size="small" onClose={close} subtitle={terms || choices ? undefined : t(field_type === "PARAGRAPH" ? "SMX0ia" : "A6M+qv")}
    footer={<><Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button><Button onClick={submit}>{t("R3BPH+")}</Button></>}>
    <div className="serverAccessFields">
      {!terms && <TextInput autoFocus maxLength={300} aria-label={t("fqVmbL")} placeholder={t("fqVmbL")} value={text}
        onChange={(value) => { setText(value); setError(""); }} onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing && !choices) submit();
        }} />}
      {(terms || choices) && <AccessEntries values={values} choices={choices} change={(next) => { setValues(next); setError(""); }} />}
      {error && <Text color="text-feedback-critical" role="alert">{error}</Text>}
    </div>
  </Modal>;
}

interface QuestionsProps {
  fields: ScreeningField[];
  pending: number;
  review?: () => void;
  disabled: boolean;
  change: (fields: ScreeningField[]) => void;
}

export function AccessQuestions({ fields, pending, disabled, review, change }: QuestionsProps) {
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState<{ index: number; field: ScreeningField }>();
  const [warning, setWarning] = useState<number>();
  const edit = (index: number) => setEditing({ index, field: fields[index] });
  const hasTerms = fields.some((field) => field.field_type === "TERMS");
  return <div className="serverAccessFields serverAccessQuestions">
    <Text color="text-muted" variant="body-xs/semibold">{t("sm+75n", { currentCount: fields.length, maxCount: maxQuestions })}</Text>
    <Reorder items={fields} onChange={change} disabled={disabled}>{(field, index) => {
      const type = types.find((type) => type.id === field.field_type);
      if (!type) return null;
      return <>
        <div className="serverAccessGrow"><Text variant="body-md/medium">{field.field_type === "TERMS" ? t("55+gic") : field.label}</Text>
          <Text variant="body-sm/medium" color="text-muted" className="serverAccessType"><type.icon size="xs" />{t(type.key)}</Text>
        </div>
        <Button variant="icon-only" icon={PencilIcon} size="small" aria-label={t("bt75uw")} disabled={disabled} onClick={() => pending ? setWarning(index) : edit(index)} />
        {fields.length > 1 && <Button variant="icon-only" icon={TrashIcon} size="small" aria-label={t("N86XcP")} disabled={disabled} onClick={() => change(fields.toSpliced(index, 1))} />}
      </>;
    }}</Reorder>
    {fields.length < maxQuestions && <>
      <Popout position="top" align="center" shouldShow={menu} onRequestOpen={() => setMenu(true)} onRequestClose={() => setMenu(false)}
        renderPopout={({ closePopout }) => <ContextMenu inline onClose={closePopout} aria-label={t("CoHdoG")}
          items={types.filter((type) => !hasTerms || type.id !== "TERMS").map(({ id, icon, key }) => ({ type: "item", id, icon, label: t(key),
            action: () => setEditing({ index: fields.length, field: { label: "", field_type: id, required: true } }) }))} />}>
        <Button variant="link" size="small" icon={CirclePlusIcon} disabled={disabled} aria-haspopup="menu" title={t("nsI4dU")}>{t("CoHdoG")}</Button>
      </Popout>
      <Text variant="body-xs/semibold" color="text-muted">{t("ID04cA")}</Text>
      <div className="serverAccessPills">{examples.map((key) => <Button key={key} variant="secondary" size="tiny" disabled={disabled}
        onClick={() => change([...fields, { label: t(key), required: true, field_type: "TEXT_INPUT" }])}>{t(key)}</Button>)}</div>
    </>}
    {warning != null && <ConfirmModal title={t("chV4Jb", { count: pending })} onClose={() => setWarning(undefined)}
      onConfirm={() => edit(warning)} confirmText={t("LW0aUP")}>{t("uNQItz")}
      {review && <Button variant="link" onClick={() => { setWarning(undefined); review(); }}>{t("szESVF")}</Button>}
    </ConfirmModal>}
    {editing && <QuestionEditor field={editing.field} close={() => setEditing(undefined)} save={(field) =>
      change(editing.index === fields.length ? [...fields, field] : fields.with(editing.index, field))} />}
  </div>;
}

export function AccessPreview({ guild, fields, applying }: { guild: Guild; fields: ScreeningField[]; applying: boolean }) {
  const [answers, setAnswers] = useState<ScreeningField[]>();
  const close = () => setAnswers(undefined);
  return <>
    <Button size="small" variant="link" icon={WindowLaunchIcon} iconPosition="end" onClick={() => setAnswers(fields)}>{t("SKNnqq")}</Button>
    {answers && <Modal size="xxl" aria-label={t("SKNnqq")} className="memberScreening-modal" onClose={close}>
      <aside className="memberScreening-sidebar"><div className="memberScreening-profile">
        <GuildArt guild={guild} fallback /><Text variant="body-md/semibold" color="text-strong">{guild.name}</Text>
        <Text variant="body-sm/normal" lineClamp={3}>{guild.description}</Text><GuildCounts guild={guild} />
      </div></aside>
      <div className="memberScreening-main">
        <div className="memberScreening-questions scroller-base scroller-thin">
          <div><Heading variant="heading-xxl/medium">{applying ? tx("cgX47Z", { guildName: guild.name }) : t("DrEEC8")}</Heading>
            <Text variant="body-sm/normal">{t(applying ? "3smSPP" : "7D3C5p")}</Text></div>
          {answers.map((field, index) => <Question key={index} field={field} disabled={false}
            change={(response) => setAnswers(answers.with(index, { ...field, response }))} />)}
        </div>
        <div className="memberScreening-footer"><Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
          {applying && <div className="memberScreening-disclaimer"><Text variant="body-xs/normal">{t("+fPCTZ")}</Text><Text variant="body-xs/normal">{t("VjgH0c")}</Text></div>}
        </div>
      </div>
    </Modal>}
  </>;
}
