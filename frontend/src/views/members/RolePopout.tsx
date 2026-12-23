import { useEffect, useMemo } from "react";
import { Scroller, Text } from "@/components/common";
import { t } from "@/i18n";
import { getMembers, useMemberStore } from "@/stores/member";
import { loadRoleCounts, loadRoleMembers, useRoleCounts } from "@/stores/actions/roleMembers";
import { getUser } from "@/stores/user";
import { displayName } from "@/utils";
import { GroupHeader, MemberItem } from "./MemberList";
import "./rolePopout.css";

const limit = 200;

export default function RolePopout({ guildId, channelId, roleId }: { guildId: string; channelId: string; roleId: string }) {
  const everyone = roleId === guildId;
  const version = useMemberStore((state) => state.v);
  const count = useRoleCounts(guildId)?.get(roleId);
  useEffect(() => {
    void loadRoleCounts(guildId, () => true).catch(() => { });
    if (!everyone) void loadRoleMembers(guildId, roleId, () => true, () => true).catch(() => { });
  }, [guildId, roleId, everyone]);
  const members = useMemo(() => getMembers(guildId).filter((member) => (everyone || member.roles.includes(roleId)) && getUser(member.user_id))
    .map((member) => ({ id: member.user_id, name: displayName(getUser(member.user_id), member).toLowerCase() }))
    .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0), [version, guildId, roleId, everyone]);
  const shown = members.slice(0, limit);
  const rest = Math.max(everyone ? 0 : count ?? 0, members.length) - shown.length;
  return <div className="rolePopout"><Scroller type="thin" role="list">
    <GroupHeader guildId={guildId} id={roleId} count={everyone ? undefined : count} />
    {shown.map(({ id }, index) => <MemberItem key={id} userId={id} guildId={guildId} channelId={channelId} index={index} total={shown.length} />)}
    {rest > 0 && <Text variant="body-sm/medium" color="text-muted" className="rolePopout-rest">{t("9oMmZC", { count: rest })}</Text>}
  </Scroller></div>;
}
