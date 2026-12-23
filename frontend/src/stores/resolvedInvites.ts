import { useEffect } from "react";
import { snowflake } from "@/utils/snowflake";
import type { Invite, GuildProfile } from "./actions/guilds";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";

interface ResolvedInvite { code: string; expires: number; bypass: boolean }
const initial = () => ({ v: 0, byGuild: new Map<string, ResolvedInvite>(), pending: new Map<string, symbol>() });
const store = defineStore(initial);
on("READY", () => store.setState(initial(), true));
on<{ code: string }>("INVITE_DELETE", ({ code }) => forgetInvite(code));

export function forgetInvite(code: string) {
  const { byGuild, pending } = store.getState();
  pending.delete(code);
  for (const [id, invite] of byGuild) {
    if (invite.code === code) {
      byGuild.delete(id);
      touch(store);
      return;
    }
  }
}

export async function resolveForProfile(code: string, request: Promise<Invite>): Promise<Invite> {
  forgetInvite(code);
  const { byGuild, pending } = store.getState();
  const token = Symbol();
  pending.set(code, token);
  try {
    const invite = await request;
    const id = invite.guild?.id;
    const expires = invite.expires_at == null ? Infinity : Date.parse(invite.expires_at);
    if (pending === store.getState().pending && pending.get(code) === token && snowflake(id) && expires > Date.now() &&
      !invite.roles?.length && !((invite.flags ?? 0) & 1) && invite.target_type == null && !invite.guild_scheduled_event &&
      (invite.state == null || invite.state === "RESOLVED") && (invite.type == null || invite.type === 0)) {
      byGuild.set(id, { code, expires, bypass: ((invite.flags ?? 0) & 8) !== 0 });
      touch(store);
    }
    return invite;
  } finally {
    if (pending.get(code) === token) pending.delete(code);
  }
}

export function getResolvedInvite(id: string) {
  const invite = store.getState().byGuild.get(id);
  return invite && invite.expires > Date.now() ? invite : undefined;
}

export function useResolvedInvite(id: string) {
  const invite = store(() => getResolvedInvite(id));
  useEffect(() => {
    if (!invite || invite.expires === Infinity) return;
    let timer: ReturnType<typeof setTimeout>;
    function schedule(expires: number) {
      const remaining = expires - Date.now();
      if (remaining > 0) timer = setTimeout(schedule, Math.min(remaining, 2_147_483_647), expires);
      else if (invite && store.getState().byGuild.get(id) === invite) forgetInvite(invite.code);
    }
    schedule(invite.expires);
    return () => clearTimeout(timer);
  }, [invite, id]);
  return invite;
}

export function profileAction(profile: GuildProfile, member: boolean, adopt: boolean, applied: boolean, invite?: Pick<ResolvedInvite, "bypass">) {
  if (member) return adopt ? "adopt" : "visit";
  if (applied) return "application";
  if (profile.features?.includes("MEMBER_VERIFICATION_GATE_ENABLED") && profile.features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL") &&
    (invite || profile.visibility === 3) && !invite?.bypass) return "apply";
  if (invite) return "invite";
  if (profile.features?.includes("DISCOVERABLE")) return "preview";
}
