import { expect, test } from "vitest";
import { leaderboardStanding } from "./leaderboardStanding";

const now = Date.parse("2026-12-20T00:00:00Z"), week = (days: number) => new Date(now - days * 86_400_000).toISOString();

test("a recent win outranks a current lead and expires after two weeks", () => {
  const data = { winning_week: week(13), winning_stat: 1, winning_value: 125 * 60_000, winning_streak: 1, current_leader_week: week(3), current_leader_stat: 2 };
  expect(leaderboardStanding(data, now)).toMatchObject({ kind: "winner", title: "Most Game Time" });
  expect(leaderboardStanding({ ...data, winning_week: week(15) }, now)).toMatchObject({ kind: "leader", title: "Most Game Days" });
  expect(leaderboardStanding({ ...data, winning_week: week(15), current_leader_week: week(9) }, now)).toBeUndefined();
});
test("several wins in a row become a streak", () => {
  expect(leaderboardStanding({ winning_week: week(7), winning_stat: 3, winning_streak: 4 }, now)?.kind).toBe("streak");
  expect(leaderboardStanding({ winning_week: "", winning_stat: 3 }, now)).toBeUndefined();
});
