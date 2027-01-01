import { useEffect, useRef, useState, type ReactNode } from "react";
import { Avatar, Checkbox, Clickable, Heading, Spinner, Text, cx } from "@/components/common";
import type { Guild, User } from "@/discord/types";
import { ChevronSmallDownIcon, ChevronSmallRightIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { useStatus } from "@/stores";
import { userAvatarURL, userTag } from "@/utils";
import { userName } from "@/utils/names";
import { ModalList } from "@/views/menus/ModalList";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { ServerIcon } from "@/views/settings/ServerIcon";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

export interface PickerRow { user: User; guilds?: Guild[] }
export interface PickerSection { type: "friends" | "members"; rows: PickerRow[]; loading?: boolean }

export const listId = "new-dm-people";
export const rowId = (index: number) => `new-dm-row-${index}`;

interface RowProps extends PickerRow {
  index: number; total: number; active: boolean; checked: boolean; disabled: boolean;
  onPick(): void; onHover(): void;
}

function Row({ user, guilds, index, total, active, checked, disabled, onPick, onHover }: RowProps) {
  const status = presenceToAvatarStatus(useStatus(user.id));
  const hidden = useStreamerMode(hidePersonalInformation);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (active) ref.current?.scrollIntoView({ block: "nearest" }); }, [active]);
  return <Clickable ref={ref} id={rowId(index)} role="checkbox" aria-checked={checked} aria-disabled={disabled} aria-posinset={index + 1} aria-setsize={total}
    className={cx("dm-row", active && "dm-active", disabled && "dm-disabled")} onClick={() => { if (!disabled) onPick(); }} onMouseEnter={onHover}>
    <Avatar src={userAvatarURL(user, false, 64)} size={32} status={status} aria-hidden />
    <span className="dm-friendName">
      <Text tag="strong" variant="body-md/medium" color="none">{userName(user)}</Text>
      <span className="dm-rowSubtitle">
        <Text tag="span" variant="body-xs/normal" color="text-muted">{hidden ? user.username : userTag(user)}</Text>
        {!!guilds?.length && <>
          <i aria-hidden />
          <span className="dm-mutualIcons" aria-hidden>{guilds.slice(0, 3).map((guild) => <ServerIcon key={guild.id} id={guild.id} size={16} />)}</span>
          <Text tag="span" variant="body-xs/normal" color="text-muted">{guilds.length === 1 ? guilds[0].name : tx("E215W7", { count: guilds.length })}</Text>
        </>}
      </span>
    </span>
    <Checkbox checked={checked} disabled={disabled} displayOnly />
  </Clickable>;
}

interface ListProps {
  sections: PickerSection[];
  titled: boolean;
  collapsed: ReadonlySet<string>;
  toggleSection(type: string): void;
  active: number;
  setActive(index: number): void;
  isChecked(id: string): boolean;
  isDisabled(id: string): boolean;
  pick(id: string): void;
  group: boolean;
  overlay?: ReactNode;
}

export const visibleRows = (sections: readonly PickerSection[], collapsed: ReadonlySet<string>) =>
  sections.flatMap((section) => collapsed.has(section.type) ? [] : section.rows);

export function PeopleList({ sections, titled, collapsed, toggleSection, active, setActive, isChecked, isDisabled, pick, group, overlay }: ListProps) {
  const total = visibleRows(sections, collapsed).length;
  let index = 0;
  if (!sections.length) return <ModalList overlay={overlay}><div className="dm-friendsEmpty" role="status">
    <Text variant="body-md/normal">{t("z3yXsY")}</Text>
    <Text variant="body-sm/normal" color="text-subtle">{t(group ? "l6Rj+t" : "7w2iq7")}</Text>
  </div></ModalList>;
  return <ModalList className={cx("dm-people", !!overlay && "dm-limited")} id={listId} role="group" fade overlay={overlay}>
    {sections.map(({ type, rows, loading }) => {
      const closed = collapsed.has(type), label = t(type === "friends" ? "TdEu5X" : "y29JXs");
      const Icon = closed ? ChevronSmallRightIcon : ChevronSmallDownIcon;
      return <div key={type}>
        {titled && <Clickable className="dm-sectionHeader" aria-expanded={!closed} aria-label={label} onClick={() => toggleSection(type)}>
          <Heading variant="heading-xs/semibold" color="text-muted">{label}</Heading><Icon size="xxs" />
        </Clickable>}
        {!closed && rows.map((row) => {
          const position = index++;
          return <Row key={row.user.id} {...row} index={position} total={total} active={position === active} checked={isChecked(row.user.id)}
            disabled={isDisabled(row.user.id)} onPick={() => pick(row.user.id)} onHover={() => setActive(position)} />;
        })}
        {!closed && loading && <div className="dm-loading"><Spinner type="spinningCircle" /></div>}
      </div>;
    })}
  </ModalList>;
}

export function useCollapsed() {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (type: string) => setCollapsed((previous) => {
    const next = new Set(previous);
    if (!next.delete(type)) next.add(type);
    return next;
  });
  return { collapsed, toggle };
}
