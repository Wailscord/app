import { Fragment, type ReactNode } from "react";
import { CheckmarkSmallBoldIcon } from "@/icons";
import { Checkbox } from "./Checkbox";
import { Text } from "./Text";
import "./select.css";

const OPTION_HEIGHT = 40;
const DESCRIBED_HEIGHT = 44;
const HEADING_HEIGHT = 26;
const FRAME = 10;

export interface SelectOption<V extends string> {
  value: V;
  label: ReactNode;
  description?: ReactNode;
  prefix?: ReactNode;
  suffix?: ReactNode;
  disabled?: boolean;
  heading?: ReactNode;
}

interface ListBoxProps<V extends string> {
  id: string;
  options: readonly SelectOption<V>[];
  selected: readonly V[];
  multiple?: boolean;
  active: number;
  width: number;
  maxVisibleItems?: number;
  empty?: ReactNode;
  onPick(value: V): void;
  onHover(index: number): void;
}

function listHeight<V extends string>(options: readonly SelectOption<V>[], count: number) {
  return options.slice(0, count).reduce((height, { description, heading }) =>
    height + (description ? DESCRIBED_HEIGHT : OPTION_HEIGHT) + (heading == null ? 0 : HEADING_HEIGHT), FRAME);
}

function Option<V extends string>({ option, multiple, selected }: { option: SelectOption<V>; multiple?: boolean; selected: boolean }) {
  const { label, description, prefix, suffix } = option;
  return <>
    <div className="listBoxItemContent" data-has-description={description ? true : undefined}>
      {prefix != null && <div className="listBoxLeading">{prefix}</div>}
      <div className="listBoxItemText">
        <Text tag="span" variant="body-md/normal" color="text-strong" className="listBoxItemLabel">{label}</Text>
        {description && <Text variant="body-sm/normal" color="text-subtle" lineClamp={1}>{description}</Text>}
      </div>
      {suffix != null && <div className="listBoxTrailing">{suffix}</div>}
    </div>
    <div className="listBoxSelectedIcon" aria-hidden>
      {multiple ? <Checkbox checked={selected} displayOnly /> : selected && <CheckmarkSmallBoldIcon size="refresh_sm" />}
    </div>
  </>;
}

export function ListBox<V extends string>({ id, options, selected, multiple, active, width, maxVisibleItems = 5, empty, onPick, onHover }: ListBoxProps<V>) {
  const maxHeight = `min(var(--reference-position-layer-max-height, 100vh), ${listHeight(options, maxVisibleItems)}px)`;
  return <div className="selectDropdown" style={{ width, maxHeight: options.length ? maxHeight : undefined }}>
    {!options.length ? <div className="selectEmpty" role="status"><Text variant="body-md/medium" color="text-muted">{empty}</Text></div>
      : <div className="listBox scroller-base scroller-thin" role="listbox" id={id} tabIndex={-1} aria-multiselectable={multiple || undefined}
        data-scrollable={options.length > maxVisibleItems}>
        {options.map((option, index) => {
          const chosen = selected.includes(option.value);
          return <Fragment key={option.value}>
            {option.heading != null && <Text variant="body-sm/semibold" color="text-muted" className="listBoxHeading" role="presentation">{option.heading}</Text>}
            <div id={`${id}-${index}`} role="option" aria-selected={chosen} aria-disabled={option.disabled || undefined}
              data-focus-visible={index === active || undefined} className="listBoxItem" onMouseEnter={() => onHover(index)}
              onMouseDown={(event) => event.preventDefault()} onClick={option.disabled ? undefined : () => onPick(option.value)}>
              <Option option={option} multiple={multiple} selected={chosen} />
            </div>
          </Fragment>;
        })}
      </div>}
  </div>;
}
