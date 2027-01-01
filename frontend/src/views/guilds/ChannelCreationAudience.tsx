import { useEffect, useMemo, useState } from "react";
import { Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { getMembers, getSortedRoles, getUser, useMemberStore, useUserStore } from "@/stores";
import { canAddChannelTarget } from "@/stores/actions/channelCreation";
import { searchGuildMembers } from "@/stores/actions/composer";
import type { OverwriteTarget } from "@/stores/actions/overwritePolicy";
import { displayName, userTag } from "@/utils/names";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";
import { AudienceList, type AudienceRow } from "./AudienceList";

function audience(guild: Guild, stage: boolean, query: string) {
  const search = query.trim().replace(/^@/, "").toLocaleLowerCase();
  const matches = (value: string) => !search || value.toLocaleLowerCase().includes(search);
  const roles: AudienceRow[] = [], members: AudienceRow[] = [];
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

export function ChannelCreationAudience({ guild, stage, selected, onChange, disabled }: {
  guild: Guild; stage: boolean; selected: OverwriteTarget[]; onChange(targets: OverwriteTarget[]): void; disabled: boolean;
}) {
  const [query, setQuery] = useState("");
  const members = useMemberStore(state => state.v), users = useUserStore(state => state.v);
  const rows = useMemo(() => audience(guild, stage, query), [guild, stage, query, members, users]);
  useEffect(() => {
    if (!disabled) searchGuildMembers(guild.id, query.trim().replace(/^@/, ""), 20);
  }, [guild.id, query, disabled]);
  return <div className="channelCreate-audience">
    {stage && <Text variant="body-sm/normal">{t("f7VbhF")}</Text>}
    <AudienceList guildId={guild.id} rows={rows} selected={selected} query={query} disabled={disabled} noRoles={guild.roles.length === 1}
      label={t(stage ? "S/6zHM" : "dMJ3Y6")} onQuery={setQuery} onChange={onChange} />
  </div>;
}
