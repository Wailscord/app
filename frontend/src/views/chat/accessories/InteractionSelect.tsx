import { useEffect, useId, useMemo, useState, type KeyboardEvent } from "react";
import { Popout, Scroller, Text } from "@/components/common";
import type { ComponentOption, SelectComponent } from "@/discord/interactionModal";
import type { User } from "@/discord/types";
import { t } from "@/i18n";
import { CheckmarkSmallIcon, ChevronSmallDownIcon } from "@/icons";
import { can, getChannel, getCurrentUserId, getGuildChannels, getMembers, getRoles, getUser } from "@/stores";
import { displayName, Permissions } from "@/utils";
import { AccessoryEmoji } from "./emoji";
import "./components.css";

interface Context {
  guild_id?: string | null;
  channel_id: string;
  mentions?: User[];
}

function selectOptions(input: SelectComponent, context: Context): ComponentOption[] {
  if (input.type === 3) return input.options ?? [];
  const channel = getChannel(context.channel_id);
  const guildId = context.guild_id ?? channel?.guild_id;
  const options: ComponentOption[] = [];
  if (input.type === 5 || input.type === 7) {
    if (guildId) {
      for (const member of getMembers(guildId)) {
        const user = getUser(member.user_id) ?? member.user;
        options.push({ value: member.user_id, label: user ? displayName(user, member) : member.user_id });
      }
    } else {
      const ids = new Set(channel?.recipient_ids);
      const me = getCurrentUserId();
      if (me) ids.add(me);
      for (const user of channel?.recipients ?? []) ids.add(user.id);
      for (const user of context.mentions ?? []) ids.add(user.id);
      for (const value of ids) {
        const user = getUser(value) ?? channel?.recipients?.find((u) => u.id === value) ?? context.mentions?.find((u) => u.id === value);
        options.push({ value, label: user ? displayName(user) : value });
      }
    }
  }
  if (guildId && (input.type === 6 || input.type === 7)) {
    for (const role of getRoles(guildId).values()) options.push({ value: role.id, label: role.name });
  }
  if (guildId && input.type === 8) {
    for (const item of getGuildChannels(guildId)) {
      if (input.channel_types?.length && !input.channel_types.includes(item.type)) continue;
      if (can(Permissions.VIEW_CHANNEL, item)) options.push({ value: item.id, label: item.name ?? item.id });
    }
  }
  return options;
}

interface SelectProps {
  component: SelectComponent;
  context: Context;
  selected: string[];
  disabled: boolean;
  onChange: (selection: string[]) => void;
  id?: string;
  label?: string;
  errorId?: string;
  descriptionId?: string;
}

export function InteractionSelect({ component, context, selected, disabled, onChange, id, label, errorId, descriptionId }: SelectProps) {
  const listId = useId();
  const [active, setActive] = useState(-1);
  const open = active >= 0;
  const needsOptions = open || selected.length > 0;
  const options = useMemo(() => needsOptions ? selectOptions(component, context) : [], [component, context, needsOptions]);
  const max = component.max_values ?? 1;
  const multiple = max > 1;
  const optional = component.required === false || (component.required == null && component.min_values === 0);
  const placeholder = component.placeholder ?? t("Otr6W2");
  const openList = () => setActive(Math.max(0, options.findIndex((o) => selected.includes(o.value))));
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [listId, active, open]);

  function pick(value: string) {
    if (disabled) return;
    if (selected.includes(value) && (multiple || optional)) onChange(selected.filter((v) => v !== value));
    else if (!multiple) onChange([value]);
    else if (selected.length < max) onChange([...selected, value]);
    if (!multiple) setActive(-1);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) openList();
      else if (options.length) setActive((active + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (open && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      if (options[active]) pick(options[active].value);
    } else if (e.key === "Tab") setActive(-1);
  }

  return <Popout position="bottom" align="left" shouldShow={open} onRequestOpen={openList} onRequestClose={() => setActive(-1)} renderPopout={() => (
    <Scroller className="componentSelectMenu" style={{ maxHeight: "min(300px, var(--reference-position-layer-max-height, 300px))" }}>
      <div id={listId} role="listbox" aria-multiselectable={multiple} aria-label={label ?? placeholder}>
        {options.length === 0 && <Text variant="body-sm/normal" color="text-subtle">{t("Ok0vZn")}</Text>}
        {options.map((option, index) => {
          const checked = selected.includes(option.value);
          return <button key={option.value} id={`${listId}-${index}`} type="button" tabIndex={-1} className="componentSelectOption" role="option"
            aria-selected={checked} data-active={index === active} disabled={disabled || (multiple && !checked && selected.length >= max)}
            onMouseDown={(e) => e.preventDefault()} onClick={() => pick(option.value)}>
            {option.emoji && <AccessoryEmoji emoji={option.emoji} />}
            <span>{option.label}{option.description && <span className="componentOptionDescription">{option.description}</span>}</span>
            {checked && <CheckmarkSmallIcon size="sm" />}
          </button>;
        })}
      </div>
    </Scroller>
  )}>
    <button id={id} type="button" role="combobox" className="componentSelect" data-placeholder={!selected.length} disabled={disabled || component.disabled} onKeyDown={onKeyDown}
      aria-controls={open ? listId : undefined} aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
      aria-label={label ?? placeholder} aria-invalid={!!errorId} aria-errormessage={errorId} aria-describedby={descriptionId} aria-required={id ? !optional : undefined}>
      <span>{selected.length ? selected.map((value) => options.find((option) => option.value === value)?.label ?? value).join(", ") : placeholder}</span>
      <ChevronSmallDownIcon size="sm" />
    </button>
  </Popout>;
}
