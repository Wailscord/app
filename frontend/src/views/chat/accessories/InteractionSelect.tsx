import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { AnchoredLayer, Checkbox, cx, InputWrapper, Spinner, Text, useClickOutside, useEscapeLayer } from "@/components/common";
import type { SelectComponent } from "@/discord/interactionModal";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, CircleCheckIcon, XSmallIcon } from "@/icons";
import { AccessoryEmoji } from "./emoji";
import { ChoiceDetail, ChoicePicture, choiceFor, findChoices, type SelectChoice, type SelectContext } from "./selectOptions";
import "./interactionSelect.css";

const VISIBLE = 5;

interface SelectProps {
  component: SelectComponent;
  context: SelectContext;
  selected: string[];
  disabled: boolean;
  loading?: boolean;
  onChange: (selection: string[]) => void;
  id?: string;
  label?: string;
  errorId?: string;
  descriptionId?: string;
}

interface ListProps {
  id: string;
  choices: SelectChoice[];
  context: SelectContext;
  selected: string[];
  multiple: boolean;
  full: boolean;
  label: string;
  width: number;
  active: number;
  onHover(index: number): void;
  onPick(choice: SelectChoice): void;
}

function ChoiceText({ choice, indent }: { choice: SelectChoice; indent: boolean }) {
  return <span className="selectChoice">
    {choice.emoji && <AccessoryEmoji emoji={choice.emoji} size={22} />}
    <span className="selectChoiceText" data-indent={indent && !choice.emoji || undefined}>
      <strong>{choice.label}</strong>
      {choice.description && <span>{choice.description}</span>}
    </span>
  </span>;
}

function ChoiceMark({ selected, multiple, entity }: { selected: boolean; multiple: boolean; entity: boolean }) {
  if (entity && multiple) return <Checkbox checked={selected} displayOnly />;
  const size = entity ? 24 : 20;
  return selected && <CircleCheckIcon size="custom" width={size} height={size} color="var(--brand-500)" secondaryColor="var(--white)" />;
}

function ChoiceList({ id, choices, context, selected, multiple, full, label, width, active, onHover, onPick }: ListProps) {
  const list = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  const emojis = choices.some((choice) => choice.emoji);
  useLayoutEffect(() => {
    const last = list.current?.children[Math.min(VISIBLE, choices.length) - 1];
    if (last instanceof HTMLElement) setHeight(last.offsetTop + last.offsetHeight + 2);
  }, [choices]);
  useLayoutEffect(() => {
    if (active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [id, active]);
  return <div ref={list} id={id} className="interactionSelectList scroller-base scroller-thin" role="listbox" aria-multiselectable={multiple || undefined}
    aria-label={label} style={{ width, maxHeight: height && `min(${height}px, var(--reference-position-layer-max-height, 100vh))` }}>
    {!choices.length && <div className="interactionSelectEmpty" role="status">{t("Ok0vZn")}</div>}
    {choices.map((choice, index) => {
      const chosen = selected.includes(choice.value);
      const disabled = multiple && full && !chosen;
      return <div key={choice.value} id={`${id}-${index}`} role="option" aria-selected={chosen} aria-disabled={disabled || undefined}
        className={cx("interactionSelectOption", choice.kind && "entity", multiple && choice.kind && "multiple", index === active && "focused")}
        onMouseEnter={() => onHover(index)} onMouseDown={(event) => event.preventDefault()} onClick={disabled ? undefined : () => onPick(choice)}>
        {choice.kind ? <span className="selectEntity">
          <span className="selectPicture"><ChoicePicture choice={choice} context={context} size={24} /></span>
          <span className="selectEntityName">{choice.label}</span><ChoiceDetail choice={choice} context={context} />
        </span> : <ChoiceText choice={choice} indent={emojis} />}
        <ChoiceMark selected={chosen} multiple={multiple} entity={!!choice.kind} />
      </div>;
    })}
  </div>;
}

function Tags({ choices, disabled, context, onRemove }: { choices: SelectChoice[]; disabled: boolean; context: SelectContext; onRemove?(value: string): void }) {
  return choices.map((choice) => <span key={choice.value} className={onRemove ? "selectPill" : "selectValueTag"}>
    {choice.emoji && <AccessoryEmoji emoji={choice.emoji} size={16} />}
    {choice.kind && <ChoicePicture choice={choice} context={context} size={16} />}
    <span>{choice.label}</span>
    {onRemove && <button type="button" tabIndex={-1} disabled={disabled} aria-label={`${t("N86XcP")} ${choice.label}`}
      onClick={(event) => { event.stopPropagation(); onRemove(choice.value); }}><XSmallIcon size="custom" width={16} height={16} /></button>}
  </span>);
}

interface FieldProps extends Record<`aria-${string}`, string | boolean | undefined> {
  id?: string;
  role: string;
  disabled: boolean;
}

function SearchField({ field, input, choices, context, multiple, open, query, placeholder, show, onQuery, onRemove }: {
  field: FieldProps; input: RefObject<HTMLInputElement | null>; choices: SelectChoice[]; context: SelectContext; multiple: boolean; open: boolean;
  query: string; placeholder: string; show(): void; onQuery(query: string): void; onRemove(value: string): void;
}) {
  const shown = multiple ? undefined : choices.at(0);
  return <div className={cx("interactionSelectValue", "searchable", multiple && choices.length > 0 && "hasPills")} onClick={() => { input.current?.focus(); show(); }}>
    {multiple && <Tags choices={choices} context={context} disabled={field.disabled} onRemove={onRemove} />}
    {shown && !query && <ChoicePicture choice={shown} context={context} size={24} />}
    <input {...field} ref={input} type="text" autoComplete="off" spellCheck={false} value={open ? query : shown?.label ?? ""}
      placeholder={shown && open ? shown.label : choices.length && !open ? undefined : placeholder} onChange={(event) => onQuery(event.currentTarget.value)} />
  </div>;
}

function useList(active: number, count: number, open: boolean, setActive: (index: number) => void, show: () => void, pick: () => void) {
  return (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) show();
      else if (count) setActive((active + (event.key === "ArrowDown" ? 1 : -1) + count) % count);
    } else if (event.key === "Enter" || event.key === " " && !(event.target instanceof HTMLInputElement)) {
      event.preventDefault();
      if (!open) show();
      else pick();
    }
  };
}

function StringValue({ choices, multiple, context, placeholder }: { choices: SelectChoice[]; multiple: boolean; context: SelectContext; placeholder: string }): ReactNode {
  if (!choices.length) return <span className="interactionSelectPlaceholder">{placeholder}</span>;
  if (multiple) return <span className="interactionSelectTags"><Tags choices={choices} context={context} disabled /></span>;
  return <Text tag="span" variant="body-md/medium" className="interactionSelectSingle">
    {choices[0].emoji && <AccessoryEmoji emoji={choices[0].emoji} size={22} />}<span>{choices[0].label}</span>
  </Text>;
}

function useDraft(selected: string[], disabled: boolean, onChange: (next: string[]) => void) {
  const [draft, setDraft] = useState<string[] | null>(null);
  const open = draft != null && !disabled;
  function close(next = draft) {
    setDraft(null);
    if (next && (next.length !== selected.length || next.some((value) => !selected.includes(value)))) onChange(next);
  }
  return { open, values: open ? draft : selected, setDraft, close };
}

export function InteractionSelect({ component, context, selected, disabled, loading, onChange, id, label, errorId, descriptionId }: SelectProps) {
  const listId = useId();
  const field = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null), button = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState(-1);
  const [query, setQuery] = useState("");
  const off = disabled || !!component.disabled;
  const { open, values, setDraft, close } = useDraft(selected, off, onChange);
  const entity = component.type !== 3;
  const max = component.max_values ?? 1;
  const multiple = max > 1;
  const optional = component.required === false || (component.required == null && component.min_values === 0);
  const placeholder = component.placeholder ?? t("Otr6W2");
  const choices = useMemo(() => open ? findChoices(component, context, query) : [], [component, context, open, query]);
  const shown = values.map((value) => choiceFor(component, context, value));
  const refs = useMemo(() => [field, layer], []);
  const show = () => { if (!off && !open) { setDraft(selected); setActive(-1); setQuery(""); } };
  const dismiss = () => close();
  useClickOutside(refs, dismiss, open);
  useEscapeLayer(dismiss, open);
  useEffect(() => { if (open && !entity) button.current?.focus(); }, [open, entity]);
  const remove = (value: string) => {
    const next = values.filter((item) => item !== value);
    if (open) setDraft(next);
    else onChange(next);
  };
  const pick = (choice?: SelectChoice) => {
    if (!choice) return;
    const chosen = values.includes(choice.value);
    if (multiple) {
      if (chosen) setDraft(values.filter((value) => value !== choice.value));
      else if (values.length < max) setDraft([...values, choice.value]);
    } else close(!chosen ? [choice.value] : optional ? [] : undefined);
  };
  const onKeyDown = useList(active, choices.length, open, setActive, show, () => pick(choices[active]));
  const fieldProps: FieldProps = {
    id, role: "combobox", disabled: off, "aria-haspopup": "listbox", "aria-expanded": open, "aria-controls": open ? listId : undefined, "aria-busy": loading,
    "aria-activedescendant": open && active >= 0 ? `${listId}-${active}` : undefined, "aria-label": label ?? placeholder, "aria-invalid": !!errorId,
    "aria-errormessage": errorId, "aria-describedby": descriptionId, "aria-required": id ? !optional : undefined,
  };
  const Chevron = open ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  const clearable = entity && !multiple && values.length > 0 && !off;
  return <div ref={field} className="interactionSelect" onKeyDown={(event) => event.key === "Tab" && open ? close() : onKeyDown(event)}>
    <InputWrapper disabled={off} error={!!errorId}>
      <div className="interactionSelectField">
        {entity ? <SearchField field={fieldProps} input={input} choices={shown} context={context} multiple={multiple} open={open} query={query}
          placeholder={placeholder} show={show} onQuery={(text) => { show(); setQuery(text); setActive(text ? 0 : -1); }} onRemove={remove} />
          : <button ref={button} type="button" {...fieldProps} className="interactionSelectValue" onClick={() => open ? close() : show()}>
            <StringValue choices={shown} multiple={multiple} context={context} placeholder={placeholder} />
          </button>}
        <div className="interactionSelectIcons">
          {loading ? <Spinner type="pulsingEllipsis" /> : <>
            {clearable && <button type="button" aria-label={t("VkKicb")} onClick={() => { if (open) close([]); else onChange([]); }}><XSmallIcon size="xs" /></button>}
            <Chevron size="sm" aria-hidden />
          </>}
        </div>
      </div>
    </InputWrapper>
    {open && <AnchoredLayer target={field} layerRef={layer} position="bottom" align="start" spacing={8} clampHeight>
      {() => <ChoiceList id={listId} choices={choices} context={context} selected={values} multiple={multiple} full={values.length >= max}
        label={label ?? placeholder} width={field.current?.offsetWidth ?? 0} active={active} onHover={setActive} onPick={pick} />}
    </AnchoredLayer>}
  </div>;
}
