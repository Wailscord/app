import { expect, test, vi } from "vitest";
import { activityStat, miniProfileStat, type WidgetConfig } from "./ProfileBoardApplication";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const label = { value_type: "custom_string", presentation_type: "text", value: "Wins" };
const text = { value_type: "data", presentation_type: "number", value: "wins" };
const icon = { value_type: "data", presentation_type: "image", value: "badge" };
const config: WidgetConfig = { application_id: "10", surfaces: {
  activity_accessory: { layout: "activity_accessory_stat", components: { stat: { fields: { label, text, icon } } } },
} };

test("only the declared activity field reaches the card, with dynamic overrides and no upward rounding", () => {
  const profile = { username: "not public here", data: { primary: { wins: 9, badge: { width: 40, height: 40, proxy_url: "https://example.org/badge" } },
    dynamic: [{ name: "wins", type: 2, value: 1999 }, { name: "other", type: 1, value: "unlisted" }] } };
  expect(activityStat(profile, config, "10", "en-US", false)).toEqual({ label: "Wins", text: "1.9K", icon: null });
  expect(activityStat(profile, config, "11", "en-US", false)).toBeUndefined();
  expect(activityStat(profile, { application_id: "10", surfaces: { widget_top: config.surfaces?.activity_accessory } }, "10", "en-US", false)).toBeUndefined();
});

test("the mini profile only displays its own published stat and rejects unrelated media", () => {
  const profile = { username: "private-here", data: { primary: { wins: 0, badge: { width: 30, height: 20, proxy_url: "https://example.org/private" } } } };
  const mini = { ...config, surfaces: { mini_profile: { layout: "mini_profile_hero_stat", components: {
    stat: { fields: { label, text } }, hero_image: { fields: { image: icon } },
  } } } };
  expect(miniProfileStat(profile, mini, "10", "en-US", false)).toEqual({ text: "Wins: 0", art: null, icon: null });
  expect(miniProfileStat(profile, config, "10", "en-US", false)).toBeUndefined();
  expect(miniProfileStat(profile, mini, "11", "en-US", false)).toBeUndefined();
  expect(miniProfileStat(profile, { ...mini, status: "draft" }, "10", "en-US", false)).toBeUndefined();
});

test("zero is not a missing value and mismatched types use only the configured fallback", () => {
  const stat = (wins: unknown) => activityStat({ data: { primary: { wins } } }, config, "10", "en-US", false);
  expect(stat(0)?.text).toBe("0");
  expect(stat("not a count")?.text).toBe("–");
  const fallback: WidgetConfig = { application_id: "10", surfaces: { activity_accessory: {
    layout: "activity_accessory_stat", components: { stat: { fields: { text: { ...text, fallback: { ...label, value: "Unranked" } } } } },
  } } };
  expect(activityStat({}, fallback, "10", "en-US", false)?.text).toBe("Unranked");
});
