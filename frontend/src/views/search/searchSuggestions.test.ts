import { afterEach, assert, beforeEach, expect, test } from "vitest";
import { G } from "@/platform/mock/fixtures/guilds";
import { U } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { mockState } from "@/platform/mock/state";
import { emit, getChannel } from "@/stores";
import { suggestions } from "./SearchInput";

beforeEach(() => { emit("READY", buildSnapshot(mockState())); });
afterEach(() => { emit("LOGOUT", null); });

function suggest(query: string, hidden = false) {
  const channel = getChannel(G.rust.ch.general);
  assert(channel);
  return suggestions(channel, query, query.length, "guild", hidden, [], false);
}

test("typed text is searched first, then offered as a sender, channel or mention that replaces all of it", () => {
  const name = U.nova.username;
  emit("GUILD_MEMBER_ADD", { guild_id: G.rust.id, user: U.nova, roles: [], joined_at: "2024-01-01T00:00:00Z" });
  const { items, start, end, people } = suggest(name);
  expect(items[0]).toMatchObject({ value: name, search: expect.any(Array) });
  expect(items[1].more).toBe(true);
  expect(items.filter((row) => row.user?.id === U.nova.id).map(({ field, heading }) => [field, heading])).toEqual([["FROM", "catERA"], ["MENTIONS", "l3K4B/"]]);
  for (const field of ["FROM", "IN", "MENTIONS"]) expect(items.filter((row) => row.field === field).length).toBeLessThanOrEqual(3);
  expect([start, end, people]).toEqual([0, name.length, name]);
});

test("text without a match offers the filters, and Streamer Mode never suggests people", () => {
  expect(suggest("zzqqxx").items.map(({ value }) => value).slice(0, 2)).toEqual(["zzqqxx", "from:"]);
  expect(suggest(U.nova.username, true)).toMatchObject({ people: "" });
  expect(suggest(U.nova.username, true).items.some((row) => row.user)).toBe(false);
});

test("Enter takes the first answer of an open filter, but not a date", () => {
  expect(suggest("has: ")).toMatchObject({ answering: true });
  expect(suggest("has: ").items[0].heading).toBe("IC7gHM");
  expect(suggest("before: ").answering).toBe(false);
  expect(suggest("hello").answering).toBe(false);
});
