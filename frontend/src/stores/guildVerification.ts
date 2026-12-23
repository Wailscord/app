import type { Channel, CurrentUser, Guild, Member, Role } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { snowflake, timestampFromId } from "@/utils/snowflake";
import { touch } from "./core";
import { on } from "./dispatcher";
import { getGuild, getRole, useGuildStore } from "./guild";
import { getMember } from "./member";
import { can } from "./permission";
import { getCurrentUser } from "./user";

const onboardingCutoff = new Date("2022-12-02T00:00:00").getTime();
export const BYPASSES_VERIFICATION = 4;
export type VerificationBlock = { kind: "claim" | "email" | "phone" } | { kind: "role"; role?: Role } |
  { kind: "member" | "account"; deadline: number; minutes: number };

function verificationLevel(guild: Guild, user: CurrentUser, member: Member | undefined): VerificationBlock | undefined {
  const level = guild.verification_level ?? 0;
  if (!level || user.phone != null) return;
  if (!guild.verification_role_id && member) {
    const onboarding = guild.features.includes("GUILD_ONBOARDING_EVER_ENABLED") && member.joined_at != null &&
      Date.parse(member.joined_at) >= onboardingCutoff;
    if (!onboarding && member.roles.some((id) => getRole(guild.id, id)?.managed === false)) return;
  }
  if (user.email == null) return { kind: "claim" };
  if (((user.flags ?? 0) | (user.public_flags ?? 0)) & 1) return;
  if (level >= 4) return { kind: "phone" };
  if (!user.verified) return { kind: "email" };
  if (level < 2) return;
  const now = Date.now();
  const joined = guild.joined_at ?? member?.joined_at;
  if (level >= 3 && joined) {
    const deadline = Date.parse(joined) + 10 * 60_000;
    if (deadline > now) return { kind: "member", deadline, minutes: 10 };
  }
  if (snowflake(user.id)) {
    const deadline = timestampFromId(user.id) + 5 * 60_000;
    if (deadline > now) return { kind: "account", deadline, minutes: 5 };
  }
}

interface Check {
  guild: Guild;
  user: CurrentUser;
  member: Member | undefined;
  text?: VerificationBlock;
  voice?: VerificationBlock;
  deadline?: number;
  timer?: ReturnType<typeof setTimeout>;
}
const checks = new Map<string, Check>();
function discard(id: string) {
  clearTimeout(checks.get(id)?.timer);
  checks.delete(id);
}
on<{ id: string }>("GUILD_DELETE", ({ id }) => discard(id));
on(["READY", "LOGOUT", "CONNECTION_CLOSED"], () => {
  for (const id of checks.keys()) discard(id);
});

export function guildVerification(id: string | null | undefined, surface: "text" | "voice" = "text"): VerificationBlock | undefined {
  if (!id) return;
  const guild = getGuild(id);
  if (!guild || (!guild.verification_level && !guild.verification_role_id)) return;
  const user = getCurrentUser();
  if (!user || guild.owner_id === user.id) return;
  const member = getMember(id, user.id);
  if ((member?.flags ?? 0) & BYPASSES_VERIFICATION) return;
  const previous = checks.get(id);
  if (previous && previous.guild === guild && previous.member === member && previous.user === user &&
    (!previous.deadline || previous.deadline > Date.now())) return previous[surface];
  if (previous) discard(id);
  const level = verificationLevel(guild, user, member);
  const roleId = guild.verification_role_id;
  const missing: VerificationBlock | undefined = roleId && member && !member.roles.includes(roleId)
    ? { kind: "role", role: getRole(id, roleId) } : undefined;
  const check: Check = { guild, user, member, text: level?.kind === "claim" ? level : missing ?? level, voice: level ?? missing };
  checks.set(id, check);
  if (level && "deadline" in level) {
    check.deadline = level.deadline;
    check.timer = setTimeout(() => {
      discard(id);
      touch(useGuildStore);
    }, Math.min(level.deadline - Date.now(), 2_147_483_647));
  }
  return check[surface];
}

export function canSendMessages(channel: Channel) {
  return !guildVerification(channel.guild_id) && can(Permissions.SEND_MESSAGES, channel);
}
