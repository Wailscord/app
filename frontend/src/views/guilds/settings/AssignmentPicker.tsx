import { Fragment, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AnchoredLayer, Text, useEscapeLayer } from "@/components/common";
import { ChannelType, type Channel, type Guild, type Role } from "@/discord/types";
import { t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { fuzzy } from "@/utils/fuzzy";
import { channelTypeIcon } from "../ChannelIcon";
import "./assignmentPicker.css";

export interface AssignmentOption {
  value: string;
  name: string;
  label: ReactNode;
  group?: string;
}

interface Props {
  hint?: string;
  placeholder: string;
  selected: string[];
  options: AssignmentOption[];
  busy: boolean;
  change(ids: string[]): void;
}

export function channelAssignment(channel: Channel, guild: Guild): AssignmentOption {
  const Icon = channelTypeIcon(channel, guild);
  return { value: channel.id, name: channel.name ?? "", label: <span className="assignmentTarget" data-child={!!channel.parent_id}>
    {channel.type !== ChannelType.GUILD_CATEGORY && <Icon size="xs" />}{channel.name}</span> };
}

export function roleAssignment(role: Role): AssignmentOption {
  return { value: role.id, name: `@${role.name}`, label: <span className="assignmentTarget">
    <span className="assignmentDot" style={{ backgroundColor: role.color ? `#${role.color.toString(16).padStart(6, "0")}` : "var(--text-muted)" }} />
    @{role.name}
  </span> };
}

interface ResultsProps {
  id: string;
  rows: AssignmentOption[];
  active: number;
  width: number;
  pick(row: AssignmentOption): void;
}

function Results({ id, rows, active, width, pick }: ResultsProps) {
  useLayoutEffect(() => { document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" }); }, [id, active]);
  return <div id={id} role="listbox" className="assignmentResults scroller-base scroller-thin" style={{ width }} onMouseDown={(event) => event.preventDefault()}>
    {rows.map((row, index) => <Fragment key={row.value}>
      {row.group && row.group !== rows[index - 1]?.group && <>
        {index > 0 && <hr />}
        <Text variant="heading-xs/semibold" color="text-strong" role="presentation">{row.group}</Text>
      </>}
      <div id={`${id}-${index}`} role="option" aria-selected={false} className="assignmentResult" data-active={index === active || undefined} onClick={() => pick(row)}>{row.label}</div>
    </Fragment>)}
  </div>;
}

export function AssignmentPicker({ hint, placeholder, selected, options, busy, change }: Props) {
  const id = useId(), field = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), layer = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState(""), [shown, show] = useState(false), [active, setActive] = useState(-1);
  const open = shown && !busy;
  const needle = query.trim().toLocaleLowerCase();
  const rows = open ? options.filter(({ name, value }) => !selected.includes(value) && (!needle || fuzzy(needle, name.toLocaleLowerCase()))) : [];
  function close() {
    show(false);
    setQuery("");
    setActive(-1);
  }
  useEscapeLayer(close, open);
  const remove = (target: string) => change(selected.filter((item) => item !== target));
  function pick(row: AssignmentOption) {
    close();
    change([...selected, row.value]);
    requestAnimationFrame(() => input.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const last = selected.at(-1);
    if (event.key === "Backspace" && !query && last) remove(last);
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!open) show(true);
      else if (rows.length) setActive((active + (event.key === "ArrowUp" ? -1 : 1) + rows.length) % rows.length);
    } else if (event.key === "Enter") { if (rows[active]) pick(rows[active]); } else return;
    event.preventDefault();
  }
  return <div className="assignmentPicker">
    <div ref={field} className="assignmentInput scroller-base scroller-none" data-disabled={busy || undefined} onClick={() => input.current?.focus()}>
      {selected.map((target) => {
        const option = options.find((row) => row.value === target);
        return <button type="button" disabled={busy} key={target} onClick={() => remove(target)} aria-description={t("/Y7vRd")}
          onKeyDown={(event) => { if (event.key === "Delete" || event.key === "Backspace") remove(target); }} aria-label={`${t("N86XcP")} ${option?.name ?? target}`}>
          {option?.label ?? target}<XSmallIcon size="custom" width={12} height={12} />
        </button>;
      })}
      <input ref={input} role="combobox" type="text" autoComplete="off" spellCheck={false} disabled={busy} value={query} placeholder={placeholder} aria-label={placeholder}
        aria-haspopup="listbox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? id : undefined}
        aria-activedescendant={rows[active] ? `${id}-${active}` : undefined} onFocus={() => show(true)} onClick={() => show(true)} onBlur={close} onKeyDown={keyDown}
        onChange={(event) => { setQuery(event.currentTarget.value); setActive(-1); show(true); }} />
    </div>
    {open && rows.length > 0 && <AnchoredLayer target={field} layerRef={layer} position="bottom" align="start" spacing={0} clampHeight>
      {() => <Results id={id} rows={rows} active={active} width={field.current?.offsetWidth ?? 0} pick={pick} />}
    </AnchoredLayer>}
    {hint && <Text variant="body-xs/normal" color="text-muted" className="assignmentHint">{hint}</Text>}
  </div>;
}
