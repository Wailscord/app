import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Avatar, Scroller, Tag, Text } from "@/components/common";
import type { User } from "@/discord/types";
import { searchGuildMembers } from "@/stores/actions/composer";
import { getMembers, useMemberStore, type StoredMember } from "@/stores/member";
import { getUser, useUserStore } from "@/stores/user";
import { displayAvatarURL } from "@/utils/cdn";
import { fuzzy } from "@/utils/fuzzy";
import { displayName, userTag } from "@/utils/names";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

export interface RolePerson {
  member: StoredMember;
  user: User;
  name: string;
  tag: string;
}

export function PersonLabel({ person }: { person: RolePerson }) {
  const { user, name, tag, member } = person;
  return <span className="guildRoleIdentity">
    <Avatar size={24} src={displayAvatarURL(user, member, member.guild_id, false, 80)} aria-hidden />
    <span className="guildRoleNames">
      <Text tag="span" color="text-strong" variant="body-sm/semibold">{name}</Text>
      {user.bot && <Tag type="BOT" verified={!!((user.public_flags ?? 0) & 65536)} />}
      {tag && <Text tag="span" color="text-subtle" variant="body-sm/normal">{tag}</Text>}
    </span>
  </span>;
}

export function useRolePeople(guildId: string, roleId: string, query: string, adding = false) {
  const members = useMemberStore((s) => s.v), users = useUserStore((s) => s.v);
  const hidden = useStreamerMode(hidePersonalInformation);
  const term = query.trim().toLowerCase();
  useEffect(() => { searchGuildMembers(guildId, term, adding ? 50 : 200); }, [guildId, term, adding]);
  const people = useMemo(() => {
    const rows: RolePerson[] = [];
    for (const member of getMembers(guildId)) {
      if (member.roles.includes(roleId) === adding) continue;
      const user = getUser(member.user_id);
      if (user) rows.push({ member, user, name: displayName(user, member), tag: hidden ? "" : userTag(user) });
    }
    if (!adding) rows.sort((a, b) => a.name.localeCompare(b.name));
    return rows;
  }, [guildId, roleId, adding, members, users, hidden]);
  const rows = useMemo(() => term ? people.filter(({ user, name, tag }) =>
    user.id === term || fuzzy(term, name.toLowerCase()) || fuzzy(term, tag.toLowerCase())) : people, [people, term]);
  return { rows, people };
}

interface ListProps {
  rows: RolePerson[];
  empty: ReactNode;
  children: (person: RolePerson) => ReactNode;
}

export function RoleMemberList({ rows, empty, children }: ListProps) {
  const [offset, setOffset] = useState(0);
  const start = Math.max(0, Math.min(offset - 10, rows.length - 30));
  const end = Math.min(rows.length, start + 30);
  const items = [];
  for (let i = start; i < end; i++) {
    const row = rows[i];
    items.push(<div key={row.user.id} className="guildRolePerson" role="listitem" aria-posinset={i + 1} aria-setsize={rows.length}>{children(row)}</div>);
  }
  return <Scroller className="guildRoleRoster" onScroll={(e) => setOffset(Math.floor(e.currentTarget.scrollTop / 40))}>
    {!rows.length ? empty : <div role="list" style={{ paddingBlockStart: start * 40, paddingBlockEnd: (rows.length - end) * 40 }}>{items}</div>}
  </Scroller>;
}
