import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { Avatar, Checkbox, Heading, Tag, Text } from "@/components/common";
import { t } from "@/i18n";
import { FlowerStarIcon, ShieldUserIcon } from "@/icons";
import { getMember, getRole, getUser } from "@/stores";
import type { OverwriteTarget } from "@/stores/actions/overwritePolicy";
import { displayAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { TagSearch } from "./settings/TagSearch";
import "./audienceList.css";

const PAGE = 50;

export interface AudienceRow extends OverwriteTarget {
  name: string;
  tag?: string;
  disabled?: boolean;
}

export function AudienceIcon({ guildId, target, size }: { guildId: string; target: OverwriteTarget; size: 16 | 20 | 24 | 32 }) {
  if (target.type === 0) {
    const role = getRole(guildId, target.id);
    const color = role?.color ? `#${role.color.toString(16).padStart(6, "0")}` : "currentColor";
    return role?.tags?.guild_connections !== undefined ? <FlowerStarIcon width={20} height={20} color={color} />
      : <ShieldUserIcon size="custom" width={size === 16 ? 16 : 20} height={size === 16 ? 16 : 20} color={color} />;
  }
  const user = getUser(target.id);
  return user && <Avatar size={size} aria-hidden src={displayAvatarURL(user, getMember(guildId, target.id), guildId, false, 32)} />;
}

interface Props {
  guildId: string;
  rows: AudienceRow[];
  selected: OverwriteTarget[];
  query: string;
  disabled: boolean;
  noRoles: boolean;
  label: string;
  error?: string;
  onQuery(query: string): void;
  onChange(targets: OverwriteTarget[]): void;
}

export function AudienceList({ guildId, rows, selected, query, disabled, noRoles, label, error, onQuery, onChange }: Props) {
  const [active, setActive] = useState(-1);
  const [limit, setLimit] = useState(PAGE);
  const id = useId();
  const checked = new Set(selected.map((target) => target.id));
  const shown = Math.max(limit, active + 1);
  useEffect(() => {
    if (active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, id]);
  function search(value: string) {
    onQuery(value);
    setActive(-1);
    setLimit(PAGE);
  }
  function toggle(target: OverwriteTarget) {
    if (checked.has(target.id)) onChange(selected.filter((row) => row.id !== target.id));
    else onChange([...selected, { id: target.id, type: target.type }]);
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && (rows[active] || query)) {
      event.preventDefault();
      const row = rows[active] ?? rows.find((option) => !option.disabled);
      if (row && !row.disabled) { toggle(row); search(""); }
    }
    if (!rows.length || event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    setActive(event.key === "ArrowDown" ? (active + 1) % rows.length : (active <= 0 ? rows.length : active) - 1);
  }
  return <div className="audienceList">
    <TagSearch tags={selected.map((target) => ({
      id: target.id, icon: <AudienceIcon guildId={guildId} target={target} size={16} />,
      name: (target.type === 0 ? getRole(guildId, target.id)?.name : displayName(getUser(target.id), getMember(guildId, target.id))) || target.id,
    }))} query={query} onQuery={search} label={t("pw+r5b")} placeholder={selected.length ? "" : t("iezLLn")} disabled={disabled}
      combobox={{ controls: id, active: rows[active] && `${id}-${active}`, onKeyDown }}
      onRemove={(target) => onChange(selected.filter((row) => row.id !== target))} />
    <Text className="audienceHint" variant="body-xs/normal">{t("rwFx85")}</Text>
    {error && <Text className="audienceHint" role="alert" variant="body-xs/normal" color="text-feedback-critical">{error}</Text>}
    <div id={id} role="listbox" aria-multiselectable aria-label={label} className="audienceRows scroller-base scroller-thin" onScroll={({ currentTarget }) => {
      if (shown < rows.length && currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 120) setLimit(shown + PAGE);
    }}>
      {noRoles && !query.trim() && <div role="presentation"><Heading variant="heading-xs/semibold" color="text-default">{t("LPJmL/")}</Heading>
        <Text variant="body-sm/normal" color="text-muted">{t("gnsna/")}</Text></div>}
      {rows.slice(0, shown).map((row, index) => <div key={row.id} role="presentation">
        {row.type !== rows[index - 1]?.type && <Heading variant="heading-xs/semibold" color="text-default">{t(row.type ? "9Oq93m" : "LPJmL/")}</Heading>}
        <button type="button" role="option" id={`${id}-${index}`} className="audienceRow" aria-selected={checked.has(row.id)} data-active={active === index || undefined}
          disabled={disabled || row.disabled} tabIndex={-1} onMouseEnter={() => { if (active >= 0) setActive(-1); }} onMouseDown={(event) => event.preventDefault()}
          onClick={() => { toggle(row); search(""); }}>
          <Checkbox displayOnly checked={checked.has(row.id)} disabled={row.disabled} />
          <AudienceIcon guildId={guildId} target={row} size={24} />
          <Text tag="span" variant={row.type ? "body-sm/normal" : "body-sm/medium"} lineClamp={1}>{row.name}</Text>
          {row.tag && <Text tag="span" variant="body-sm/normal" color="text-muted" lineClamp={1}>{row.tag}</Text>}
          {row.type === 1 && getUser(row.id)?.bot && <Tag type="BOT" />}
          <Text tag="span" className="audienceKind" variant="body-xs/normal" color="text-muted">{t(row.type ? "UAJxZi" : "ZxoFOG")}</Text>
        </button>
      </div>)}
      {!rows.length && (!!query || !noRoles) && <Text variant="body-sm/normal" color="text-muted">{t("fAW3z4")}</Text>}
    </div>
  </div>;
}
