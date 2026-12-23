import { describe, expect, test } from "vitest";
import type { Guild } from "@/discord/types";
import { ALL, Permissions as P } from "@/utils/permissions";
import { computeFromInputs, threadPermissions, type PermissionInputs } from "./permission";

const guild = { id: "g", owner_id: "owner", name: "", icon: null, features: [], roles: [], emojis: [], mfa_level: 0 } as Guild;
const roles = new Map([
  ["g", { permissions: String(P.VIEW_CHANNEL | P.SEND_MESSAGES | P.READ_MESSAGE_HISTORY) }],
  ["mod", { permissions: String(P.MANAGE_MESSAGES | P.KICK_MEMBERS) }],
  ["admin", { permissions: String(P.ADMINISTRATOR) }],
]);
const base: PermissionInputs = {
  guild,
  member: { roles: [] },
  userId: "u",
  roles,
  overwrites: [],
  currentUserId: "u",
  currentUserMfa: true,
  currentUserIsGuest: false,
};

describe("computePermissions", () => {
  test("@everyone plus member roles", () => {
    const p = computeFromInputs({ ...base, member: { roles: ["mod"] } });
    expect(p).toBe(P.VIEW_CHANNEL | P.SEND_MESSAGES | P.READ_MESSAGE_HISTORY | P.MANAGE_MESSAGES | P.KICK_MEMBERS);
  });

  test("owner and administrator get everything", () => {
    expect(computeFromInputs({ ...base, userId: "owner" })).toBe(ALL);
    expect(computeFromInputs({ ...base, member: { roles: ["admin"] } })).toBe(ALL);
  });

  test("overwrites apply @everyone, then roles combined, then the member", () => {
    const overwrites = [
      { id: "g", type: 0 as const, allow: "0", deny: String(P.SEND_MESSAGES | P.VIEW_CHANNEL) },
      { id: "mod", type: 0 as const, allow: String(P.VIEW_CHANNEL), deny: "0" },
      { id: "u", type: 1 as const, allow: String(P.SEND_MESSAGES), deny: String(P.READ_MESSAGE_HISTORY) },
    ];
    const p = computeFromInputs({ ...base, member: { roles: ["mod"] }, overwrites });
    expect(p & P.VIEW_CHANNEL).toBe(P.VIEW_CHANNEL);
    expect(p & P.SEND_MESSAGES).toBe(P.SEND_MESSAGES);
    expect(p & P.READ_MESSAGE_HISTORY).toBe(0n);
  });

  test("timed out and quarantined members keep read access only", () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    expect(computeFromInputs({ ...base, member: { roles: ["mod"], communication_disabled_until: future } })).toBe(
      P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY,
    );
    expect(computeFromInputs({ ...base, member: { roles: [], flags: 1 << 7 } })).toBe(P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY);
  });

  test("elevated permissions need MFA when the guild requires it", () => {
    const p = computeFromInputs({ ...base, guild: { ...guild, mfa_level: 1 }, member: { roles: ["mod"] }, currentUserMfa: false });
    expect(p & P.KICK_MEMBERS).toBe(0n);
    expect(p & P.SEND_MESSAGES).toBe(P.SEND_MESSAGES);
  });

  test("threads derive SEND_MESSAGES from SEND_MESSAGES_IN_THREADS", () => {
    const parent = P.VIEW_CHANNEL | P.SEND_MESSAGES_IN_THREADS;
    const thread = { id: "t", type: 11 as const };
    expect(threadPermissions(thread, parent, false, false) & P.SEND_MESSAGES).toBe(P.SEND_MESSAGES);
    expect(threadPermissions({ ...thread, type: 12 }, parent, false, false)).toBe(0n);
    expect(threadPermissions({ ...thread, thread_metadata: { locked: true, archived: false, auto_archive_duration: 0, archive_timestamp: "" } }, parent, true, false) & P.SEND_MESSAGES).toBe(0n);
  });
});
