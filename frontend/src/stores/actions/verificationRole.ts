import type { Role } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { canViewGuildContent } from "../channelAccess";
import { emit } from "../dispatcher";
import { getGuildExperimentBucket } from "../experiments";
import { getGuild, getRole, isJoinedGuild } from "../guild";
import { getMember } from "../member";
import { can } from "../permission";
import { getRolePreview } from "../rolePreview";
import { getCurrentUserId } from "../user";
import { privatePanelSession } from "./privatePanelSession";
import { verificationCandidate } from "./rolePolicy";

const experiment = murmurhash3("2026-04_guild_verification_role");

export async function reviewVerificationRole(id: string, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && snowflake(id) && isJoinedGuild(id) && canViewGuildContent(id) &&
    !getRolePreview(id) && !!getMember(id, getCurrentUserId()) && can(Permissions.MANAGE_GUILD, getGuild(id)));
  async function enabled() {
    session.assertCurrent();
    if (getGuildExperimentBucket(id, experiment) === 1) return true;
    const gates = await session.request<{ guild_verification_role_enabled?: boolean }>("GET", `/guilds/${id}/config-gates`);
    return gates?.guild_verification_role_enabled === true;
  }
  const canSet = await enabled();
  session.assertCurrent();
  async function save(previous: string | null, role: Role | null) {
    const next = role?.id ?? null;
    function check() {
      session.assertCurrent();
      if ((getGuild(id)?.verification_role_id ?? null) !== previous || next === previous ||
          (role && (!canSet || !snowflake(role.id) || getRole(id, role.id) !== role || !verificationCandidate(id, role)))) {
        throw new DOMException("Verification role changed", "AbortError");
      }
    }
    check();
    if (role && !await enabled()) throw new DOMException("Verification roles unavailable", "AbortError");
    const saved = await session.request<{ id: string; verification_role_id: string | null }>("PATCH", `/guilds/${id}`,
      { verification_role_id: next }, undefined, check);
    session.assertCurrent();
    if (saved?.id !== id || saved.verification_role_id !== next) throw new Error("Unexpected verification role");
    const current = getGuild(id)?.verification_role_id ?? null;
    if (current === next) return;
    if (current !== previous || (next && !getRole(id, next))) throw new DOMException("Verification role changed", "AbortError");
    emit("GUILD_UPDATE", { id, verification_role_id: next });
  }
  return { canSet, save };
}
