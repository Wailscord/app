import { expect, test } from "vitest";
import { ChannelType, type User } from "@/discord/types";
import { groupInviteName } from "./names";

const people = ["Ada", "Dax", "Iris", "Kai", "Nova"].map((name, i) => ({ id: String(i), username: name }) as User);
const name = (count: number, channel = {}) => groupInviteName({ id: "9", type: ChannelType.GROUP_DM, ...channel }, people.slice(0, count), (id) => id === "0" ? "Addie" : null);

test("an unnamed group lists up to three people and counts the rest", () => {
  expect(name(2, { name: "Crew" })).toBe("Crew");
  for (const count of [1, 2, 3]) expect(name(count)).toContain("Addie");
  expect(name(3)).toContain("Iris");
  expect(name(5)).toContain("2");
  expect(name(5)).not.toMatch(/Kai|Nova/);
});
