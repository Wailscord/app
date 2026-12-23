import { expect, test } from "vitest";
import { inviteTimeLeft } from "./InviteExpiry";

const now = Date.parse("2026-12-01T12:00:00Z");
const after = (minutes: number) => inviteTimeLeft(new Date(now + minutes * 60_000).toISOString(), now);

test("invites count down only during their last week, in whole units", () => {
  expect(after(7 * 1440 + 1)).toBeUndefined();
  expect(after(0)).toBeUndefined();
  expect(inviteTimeLeft(null, now)).toBeUndefined();
  expect(after(2 * 1440 + 90)).toBe("Invite expires in 2 days");
  expect(after(119)).toBe("Invite expires in 1 hour");
  expect(after(0.5)).toBe("Invite expires in 1 minute");
});
