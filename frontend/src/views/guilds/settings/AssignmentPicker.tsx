import type { ReactNode } from "react";
import { Text } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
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

export function AssignmentPicker({ hint, placeholder, selected, options, busy, change }: Props) {
  function matches(input: string) {
    const query = input.trim().toLocaleLowerCase();
    let group: string | undefined;
    return options.filter(({ name, value }) => !selected.includes(value) && (!query || fuzzy(query, name.toLocaleLowerCase()))).map((option) => {
      const heading = option.group === group ? undefined : option.group;
      group = option.group;
      return { ...option, heading };
    });
  }
  return <div className="assignmentPicker">
    {!!selected.length && <div className="assignmentTags" role="group" aria-label={t("VMNfsY")}>{selected.map((id) => {
      const target = options.find((row) => row.value === id);
      return <button type="button" disabled={busy} key={id} onClick={() => change(selected.filter((item) => item !== id))} aria-description={t("/Y7vRd")}
        onKeyDown={(event) => { if (event.key === "Delete" || event.key === "Backspace") change(selected.filter((item) => item !== id)); }}
        aria-label={`${t("N86XcP")} ${target?.name ?? id}`}>
        {target?.label ?? id}<XSmallIcon size="xxs" />
      </button>;
    })}</div>}
    <SearchableSelect value="" text={placeholder} label={placeholder} disabled={busy} maxVisibleItems={6}
      options={matches} onChange={(id) => change([...selected, id])} />
    {hint && <Text variant="body-xs/normal" color="text-subtle">{hint}</Text>}
  </div>;
}
