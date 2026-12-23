import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import type { GameRecord } from "@/discord/games";
import { GameProfileEmbeds } from "./GameProfileEmbeds";

const state = vi.hoisted(() => ({ visible: true, allowed: false, lookup: vi.fn<(id: string) => GameRecord | undefined>() }));
vi.mock("@/platform/native", () => ({ proxied: (url: string) => url }));
vi.mock("@/stores/actions/statusGames", () => ({ useGameRecord: state.lookup }));
vi.mock("@/stores", async (load) => {
  const stores = await load<typeof import("@/stores")>();
  return { ...stores, useCurrentUser: () => ({ id: "10", nsfw_allowed: state.allowed }),
    useUserSetting: (setting: unknown) => setting === stores.renderEmbeds ? state.visible : "ON_CLICK" };
});
const game = { id: "1", name: "Hidden Game", l30_rank: 7, screenshot_urls: ["https://cdn.discordapp.com/shot.png"] };
const render = (spoiler = false) => renderToStaticMarkup(<GameProfileEmbeds ids={["1"]} spoiler={spoiler} edited={null} />);

beforeEach(() => {
  state.visible = true;
  state.allowed = false;
  state.lookup.mockReset().mockReturnValue(game);
});

test("spoilers and disabled previews do not request game records or render media", () => {
  expect(render(true)).not.toMatch(/Hidden Game|shot.png|Global Rank/);
  state.visible = false;
  expect(render()).toBe("");
  expect(state.lookup).not.toHaveBeenCalled();
});

test("only available, age-appropriate profiles show the action, rank and screenshot fallback", () => {
  state.lookup.mockReturnValueOnce(undefined).mockReturnValueOnce({ ...game, game_flags: 1 });
  expect(render()).toBe("");
  expect(render()).toBe("");
  state.lookup.mockReturnValue({ ...game, content_classification: { developer_age_restricted: true } });
  expect(render()).toBe("");
  state.allowed = true;
  const html = render();
  expect(html).toContain("Hidden Game");
  expect(html).toContain("#7 Global Rank");
  expect(html).toContain("shot.png");
});
