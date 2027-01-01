import { hasPermission, Permissions } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { ME } from "../fixtures/users";
import { guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { fail, ok, type Req, type Route } from "./core";

const needed: Partial<Record<string, bigint>> = {
  role: Permissions.MANAGE_ROLES,
  kick: Permissions.MANAGE_GUILD | Permissions.KICK_MEMBERS,
  timeout: Permissions.MANAGE_GUILD | Permissions.MODERATE_MEMBERS,
};
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === "string");

function bulk(req: Req, state: MockState) {
  const [id, action] = req.params, guild = visibleGuild(id), permission = needed[action];
  if (!guild || permission === undefined || !hasPermission(guildPermissions(guild), permission)) return fail(403, 50013, "Missing Permissions");
  const { user_ids, role_ids, action: change, communication_disabled_until } = req.body;
  if (!strings(user_ids) || user_ids.length > (action === "role" ? 100 : 200) || action === "role" && !strings(role_ids)) return fail(400, 50035, "Invalid members");
  const applied: string[] = [], failed: { user_id: string }[] = [];
  for (const userId of user_ids) {
    const index = guild.members.findIndex((member) => member.user_id === userId), member = guild.members[index];
    if (!member || userId === ME.id || userId === guild.properties.owner_id) { failed.push({ user_id: userId }); continue; }
    applied.push(userId);
    if (action === "kick") {
      guild.members.splice(index, 1);
      guild.memberCount--;
      dispatch("GUILD_MEMBER_REMOVE", { guild_id: id, user: { id: userId } });
      continue;
    }
    const picked = strings(role_ids) ? role_ids : [];
    const patch = action === "timeout" ? { communication_disabled_until: typeof communication_disabled_until === "string" ? communication_disabled_until : null }
      : { roles: change === "add" ? [...new Set([...member.roles, ...picked])] : member.roles.filter((role) => !picked.includes(role)) };
    guild.members[index] = { ...member, ...patch };
    dispatch("GUILD_MEMBER_UPDATE", { ...guild.members[index], guild_id: id, user: { id: userId } });
  }
  state.refreshMemberLists.get(id)?.();
  return ok({ applied_user_ids: applied, unchanged_user_ids: [], failed });
}

export const bulkMemberRoutes: Route[] = [{ method: "POST", pattern: /^\/guilds\/(\d+)\/bulk\/(role|kick|timeout)$/, handler: bulk }];
