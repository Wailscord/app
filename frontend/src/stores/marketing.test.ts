import { expect, it } from "vitest";
import type { MarketingPerkCard, MarketingProperties } from "@/discord/marketingProto";
import { marketingProto } from "@/discord/proto";
import { formatCopy, nitroHomeCards, placeCards, readMarketing } from "./marketing";

const HOUR = 3600_000, start = Date.UTC(2026, 11, 1), userId = "100000000000000001";
const card = (surface: MarketingPerkCard): MarketingProperties => ({ nitroPerkCard: { header: "Card", placements: [2], ...surface } });
const promotion = (properties: MarketingProperties[], startDate?: string) => ({
  id: "1", promotion_type: 5, start_date: new Date(start).toISOString(), end_date: new Date(start + 100 * HOUR).toISOString(),
  marketing_components: properties.map((value, index) => ({ id: String(index + 10), promotion_id: "1", properties: marketingProto(value), start_date: startDate })),
});
const home = (properties: MarketingProperties[], now = start + HOUR) => nitroHomeCards(readMarketing([promotion(properties)]), userId, now);

it("shows banner cards under their heading and moves them to the rewards without one", () => {
  const banner = card({ nitroHomeSection: 2 }), header = { nitroHomeSectionHeader: { header: "Winter" } };
  expect(home([banner, header, card({ nitroHomeSection: 3 })])).toMatchObject({ header: { surface: { header: "Winter" } }, banner: [{ id: "10" }], whatsNew: [{ id: "12" }], rewards: [] });
  expect(home([banner])).toMatchObject({ header: undefined, banner: [], rewards: [{ id: "10" }] });
});

it("leaves out cards for other places, ended campaigns and members a timed card has not reached", () => {
  expect(home([card({ placements: [1] }), card({ header: " " })]).rewards).toEqual([]);
  expect(home([card({})], start + 100 * HOUR).rewards).toEqual([]);
  const timed = readMarketing([promotion([card({})], new Date(start).toISOString())]);
  expect(nitroHomeCards(timed, userId, start).rewards).toEqual([]);
  expect(nitroHomeCards(timed, userId, start + 5 * HOUR).rewards).toHaveLength(1);
});

it("puts a positioned card in its slot and the others last", () => {
  const { whatsNew } = home([card({ header: "last", nitroHomeSection: 3 }), card({ header: "second", position: 2, nitroHomeSection: 3 }), card({ header: "far", position: 9, nitroHomeSection: 3 })]);
  expect(placeCards(["a", "b"], whatsNew, ({ surface }) => surface.header)).toEqual(["a", "second", "b", "far", "last"]);
});

it("fills in the countdown and hides copy it cannot fill in", () => {
  const copy = "{days_left, plural, one {# day} other {# days}} left";
  expect(formatCopy(copy, { days_left: 1 })).toBe("1 day left");
  expect(formatCopy(copy, { days_left: 4 })).toBe("4 days left");
  expect(formatCopy(copy, {})).toBe("");
});
