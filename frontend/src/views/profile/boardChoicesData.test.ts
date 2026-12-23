import { expect, test, vi } from "vitest";
import { applicationOptions, boardChoices, choiceKey, type AppChoice } from "./boardChoicesData";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const surfaces = { widget_top: {}, widget_bottom: {}, add_widget_preview: { layout: "add_widget_preview_hero" } };
function option(id: string, overrides: Partial<AppChoice> = {}): AppChoice {
  return { app: { id, name: id }, config: { application_id: id, surfaces }, featured: true,
    linked: false, lastPlayed: 0, recent: 0, duration: 0, ...overrides };
}

test("the first widget config must match the application and provide all three Board surfaces", () => {
  const { app, config } = option("10");
  const other = option("20");
  const featured = { applications: [app, other.app], configs: {
    "10": [{ ...config, surfaces: { widget_top: {}, widget_bottom: {} } }, config],
    "20": [config],
    "30": [option("30").config],
  } };
  expect(applicationOptions(featured)).toEqual([]);
  const catalog = { applications: [app], configs: { "10": [config] } };
  expect(applicationOptions(catalog, catalog)).toEqual([{ app, config, featured: true }]);
  expect(applicationOptions(undefined, catalog)).toEqual([{ app, config, featured: false }]);
});

test("empty drafts occupy their slot and a promoted fallback application only appears once", () => {
  const linked = option("1346069614634864772", { linked: true });
  const recent = option("11", { recent: 200, lastPlayed: 200, duration: 900 });
  const options = boardChoices([
    { id: "local-a", data: { type: "favorite_games", games: [] } },
    { id: "local-b", data: { type: "application", application_id: "12" } },
  ], [recent, linked, option("12", { linked: true }), option("13", { linked: true, featured: false })]);
  expect(options.suggestions.map(choiceKey)).toEqual(["application:1346069614634864772", "application:11", "played_games", "current_games", "want_to_play_games"]);
  expect(options.apps.map(choiceKey)).not.toContain("application:12");
  expect(options.interests).not.toContain("favorite_games");
});

test("highlighting a group preserves recency within each group without changing the Board carousel", () => {
  const choices = [option("10", { recent: 100 }), option("20", { recent: 400, linked: true }), option("30", { recent: 300 }), option("40", { recent: 200, linked: true, duration: 60 })];
  const options = boardChoices([], choices, false, new Set(["10", "30"]));
  expect(options.apps.map(({ app }) => app.id)).toEqual(["30", "10", "20", "40"]);
  expect(options.suggestions.slice(0, 2).map(choiceKey)).toEqual(["application:40", "application:20"]);
});
test("suggestions prioritize connected playtime but Game Stats sorts by recent activity then name", () => {
  const options = boardChoices([], [
    option("10", { linked: true, duration: 21, lastPlayed: 1 }),
    option("20", { linked: true, duration: 21, lastPlayed: 2 }),
    option("30", { linked: true, duration: 20, lastPlayed: 500, recent: 500 }),
    option("40", { duration: 999, lastPlayed: 700, recent: 700 }),
  ]);
  expect(options.suggestions.map(choiceKey)).toEqual(["application:20", "application:10", "favorite_games", "played_games", "current_games", "want_to_play_games"]);
  expect(options.apps.map(({ app }) => app.id)).toEqual(["40", "30", "10", "20"]);
});
