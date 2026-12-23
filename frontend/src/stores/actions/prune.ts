import type { Role } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import { canViewGuildContent } from "../channelAccess";
import { onDispatch } from "../dispatcher";
import { getGuild, getSortedRoles, isJoinedGuild } from "../guild";
import { getMember } from "../member";
import { computePermissions } from "../permission";
import { getCurrentUserId } from "../user";
import { privatePanelSession } from "./privatePanelSession";
import { pruneAllowed, pruneRoleOptions } from "./prunePolicy";

function available(id: string) {
  return snowflake(id) && isJoinedGuild(id) && canViewGuildContent(id);
}

export function canPruneMembers(id: string) {
  const guild = getGuild(id), me = getCurrentUserId();
  return !!guild && !!me && available(id) && pruneAllowed(guild, me, computePermissions(guild));
}

export function pruneRoles(id: string) {
  const guild = getGuild(id), me = getCurrentUserId();
  if (!guild || !me || !canPruneMembers(id)) return [];
  return pruneRoleOptions(guild, me, getMember(id, me)?.roles ?? [], getSortedRoles(id));
}

export interface PruneSelection { days: 7 | 30; roles: readonly Role[] }
export interface PruneEstimate { count: number; finished: boolean; submit?: () => Promise<void> }

interface Preview {
  guild_id: string;
  prune?: { is_preview: boolean; is_finished: boolean; days: number; include_roles: string[]; prune_count: number | string };
}

export function watchPruneEstimate(id: string, selection: PruneSelection, publish: (result: PruneEstimate | null) => void) {
  const { days } = selection;
  const roles = selection.roles.slice();
  const ids = roles.map((role) => role.id);
  const expected = new Set(ids);
  const valid = () => {
    if ((days !== 7 && days !== 30) || ids.length !== expected.size || !canPruneMembers(id)) return false;
    if (!roles.length) return true;
    const options = pruneRoles(id);
    return roles.every((role) => options.includes(role));
  };
  if (!valid()) throw new DOMException("Unavailable prune selection", "AbortError");
  let active = true, accepted = false, finished = false, submitted = false;
  let count = -1;
  const session = privatePanelSession(() => active && valid());
  const path = `/guilds/${id}/prune`;
  const close = () => {
    active = false;
    off();
    clearTimeout(timer);
  };
  const fail = () => {
    if (!active) return;
    close();
    publish(null);
  };
  let expires = 0;
  const submit = async () => {
    session.assertCurrent();
    if (submitted) throw new DOMException("Already submitted", "AbortError");
    submitted = true;
    clearTimeout(timer);
    await session.request("POST", path, { days, compute_prune_count: false, include_roles: ids }, undefined, () => {
      if (Date.now() >= expires) throw new DOMException("Expired prune estimate", "AbortError");
    });
  };
  const update = () => {
    if (!accepted || count < 0 || !active) return;
    try { session.assertCurrent(); } catch { fail(); return; }
    if (finished) {
      off();
      clearTimeout(timer);
      expires = Date.now() + 3_600_000;
      timer = setTimeout(fail, 3_600_000);
    }
    publish({ count, finished, submit: finished && count > 0 ? submit : undefined });
  };
  const off = onDispatch(({ t, d }) => {
    if (t !== "GUILD_PRUNE_UPDATE" || finished) return;
    const event = d as Preview;
    const p = event?.prune;
    if (event?.guild_id !== id || p?.is_preview !== true || typeof p.is_finished !== "boolean" || p.days !== days ||
      !Array.isArray(p.include_roles) || p.include_roles.length !== ids.length || new Set(p.include_roles).size !== ids.length ||
      !p.include_roles.every((role) => expected.has(role))) return;
    const next = typeof p.prune_count === "string" && /^\d+$/.test(p.prune_count) ? Number(p.prune_count) : p.prune_count;
    if (typeof next !== "number" || !Number.isSafeInteger(next) || next < 0 || next < count) return;
    count = next;
    finished = p.is_finished;
    update();
  });
  let timer = setTimeout(fail, 60_000);
  const query: Record<string, string[]> = { days: [String(days)] };
  if (ids.length) query.include_roles = ids;
  void session.request("GET", `${path}/v2`, undefined, query).then(() => { accepted = true; update(); }, fail);
  return close;
}
