import { useEffect, useId, useMemo, useState, type KeyboardEvent } from "react";
import { Avatar, Text, TextInput } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { CheckmarkSmallBoldIcon, ShieldIcon, XSmallIcon } from "@/icons";
import { getMember, getMembers, getRole, getSortedRoles, getUser, useMemberStore, useUserStore } from "@/stores";
import { canAddChannelTarget } from "@/stores/actions/channelCreation";
import { searchGuildMembers } from "@/stores/actions/composer";
import type { OverwriteTarget } from "@/stores/actions/overwritePolicy";
import { displayAvatarURL } from "@/utils/cdn";
import { displayName, userTag } from "@/utils/names";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";

interface Row extends OverwriteTarget { name: string; tag?: string; disabled?: boolean }

function audience(guild: Guild, stage: boolean, query: string) {
  const search = query.trim().replace(/^@/, "").toLocaleLowerCase();
  const matches = (value: string) => !search || value.toLocaleLowerCase().includes(search);
  const roles: Row[] = [], members: Row[] = [];
  if (!query.startsWith("@")) {
    for (const role of getSortedRoles(guild.id)) {
      if (role.id === guild.id || hasPermission(parsePermissions(role.permissions), Permissions.ADMINISTRATOR) || !matches(role.name)) continue;
      const target = { type: 0, id: role.id } as const;
      roles.push({ ...target, name: role.name, disabled: !canAddChannelTarget(guild, target, stage) });
    }
  }
  for (const member of getMembers(guild.id)) {
    const user = getUser(member.user_id);
    if (!user) continue;
    const name = displayName(user, member);
    if (!matches(name) && !matches(user.username) && !matches(user.discriminator ?? "")) continue;
    const target = { type: 1, id: user.id } as const;
    if (canAddChannelTarget(guild, target, stage)) members.push({ ...target, name, tag: userTag(user) });
  }
  members.sort((a, b) => a.name.localeCompare(b.name));
  return [...roles, ...members];
}

function TargetIcon({ guildId, target }: { guildId: string; target: OverwriteTarget }) {
  if (target.type === 0) {
    const role = getRole(guildId, target.id);
    return <ShieldIcon size="sm" color={role?.color ? `#${role.color.toString(16).padStart(6, "0")}` : "currentColor"} />;
  }
  const user = getUser(target.id);
  return user && <Avatar size={24} aria-hidden src={displayAvatarURL(user, getMember(guildId, target.id), guildId, false, 32)} />;
}

export function ChannelCreationAudience({ guild, stage, selected, onChange, disabled }: {
  guild: Guild; stage: boolean; selected: OverwriteTarget[]; onChange(targets: OverwriteTarget[]): void; disabled: boolean;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const [limit, setLimit] = useState(50);
  const id = useId();
  const members = useMemberStore(state => state.v), users = useUserStore(state => state.v);
  const rows = useMemo(() => audience(guild, stage, query), [guild, stage, query, members, users]);
  const checked = new Set(selected.map(target => target.id));
  const shown = Math.max(limit, active + 1);
  useEffect(() => {
    if (active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, id]);
  useEffect(() => {
    if (!disabled) searchGuildMembers(guild.id, query.trim().replace(/^@/, ""), 20);
  }, [guild.id, query, disabled]);
  function toggle(target: OverwriteTarget) {
    if (checked.has(target.id)) onChange(selected.filter(row => row.id !== target.id));
    else onChange([...selected, { id: target.id, type: target.type }]);
    setQuery("");
    setActive(-1);
  }
  function navigate(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    const last = selected.at(-1);
    if (event.key === "Backspace" && !query && last) toggle(last);
    if (event.key === "Enter" && (rows[active] || query)) {
      event.preventDefault();
      const row = rows[active] ?? rows.find(option => !option.disabled);
      if (row && !row.disabled) toggle(row);
    }
    if (!rows.length || event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const index = event.key === "ArrowDown" ? (active + 1) % rows.length : (active <= 0 ? rows.length : active) - 1;
    setActive(index);
  }
  return <div className="channelCreate-audience">
    {stage && <Text variant="body-sm/normal">{t("f7VbhF")}</Text>}
    {!!selected.length && <div className="channelCreate-chips">{selected.map(target => {
      const name = target.type === 0 ? getRole(guild.id, target.id)?.name : displayName(getUser(target.id), getMember(guild.id, target.id));
      return <button type="button" key={target.id} disabled={disabled} onClick={() => toggle(target)}>
        <TargetIcon guildId={guild.id} target={target} /><bdi>{name || target.id}</bdi><XSmallIcon size="xs" aria-label={t("N86XcP")} />
      </button>;
    })}</div>}
    <TextInput autoFocus role="combobox" aria-expanded aria-controls={id} aria-activedescendant={rows[active] ? `${id}-${active}` : undefined}
      aria-label={t("pw+r5b")} placeholder={t("iezLLn")} value={query} disabled={disabled} autoComplete="off" onKeyDown={navigate}
      onChange={value => { setQuery(value); setActive(-1); setLimit(50); }} />
    <Text variant="body-xs/normal" color="text-muted">{t("rwFx85")}</Text>
    <div id={id} role="listbox" aria-multiselectable aria-label={t(stage ? "S/6zHM" : "dMJ3Y6")} className="channelCreate-list scroller-base scroller-thin"
      onScroll={({ currentTarget }) => {
        if (shown < rows.length && currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 120) setLimit(shown + 50);
      }}>
      {!query.trim() && guild.roles.length === 1 && <div>
        <h3 className="guilds-label">{t("LPJmL/")}</h3>
        <Text variant="body-sm/normal" color="text-muted">{t("gnsna/")}</Text>
      </div>}
      {(rows.length > shown ? rows.slice(0, shown) : rows).map((row, index) => <div key={row.id} role="presentation">
        {row.type !== rows[index - 1]?.type && <h3 className="guilds-label">{t(row.type ? "9Oq93m" : "LPJmL/")}</h3>}
        <button type="button" role="option" id={`${id}-${index}`} aria-selected={checked.has(row.id)} data-active={active === index}
          disabled={disabled || row.disabled} tabIndex={-1} onMouseDown={event => event.preventDefault()} onClick={() => toggle(row)}>
          <TargetIcon guildId={guild.id} target={row} /><bdi>{row.name}</bdi>
          {row.tag && <Text variant="body-sm/normal" color="text-muted" lineClamp={1}>{row.tag}</Text>}
          <span className="channelCreate-check">{checked.has(row.id) && <CheckmarkSmallBoldIcon size="xs" />}</span>
        </button>
      </div>)}
      {!rows.length && (!!query || guild.roles.length > 1) && <Text variant="body-sm/normal" color="text-muted">{t("fAW3z4")}</Text>}
    </div>
  </div>;
}
