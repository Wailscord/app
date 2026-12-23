import { expect, test } from "vitest";
import type { GameRecord } from "@/discord/games";
import type { Message } from "@/discord/types";
import { toggleBoardGame } from "@/views/profile/boardDraft";
import type { ProfileWidget } from "@/views/profile/contentTypes";
import { announcementParts } from "./announcementParts";
import { reviewSummary, showsOpenCritic, steamReviews } from "./reviews";
import { gameLinks, storeLinks } from "./storeLinks";

const game: GameRecord = { id: "20", name: "Moonvale" };
const sites = (...rows: [number, string][]) => rows.map(([category, url]) => ({ category, url }));

test("Game Pass and Steam lead the stores, and Epic only shows for its own games", () => {
  const websites = sites([20, "https://battle.net/a"], [16, "https://epicgames.com/a"], [13, "https://store.steampowered.com/app/7"]);
  const listed: GameRecord = { ...game, websites, third_party_skus: [{ distributor: "xbox_game_pass", id: "XB" }] };
  expect(storeLinks(listed).map((link) => link.action)).toEqual(["8JZmmF", "P+ePTG", "x9at20"]);
  expect(storeLinks({ ...listed, id: "356877880938070016" }).map((link) => link.action)).toContain("BwX0UW");
  expect(storeLinks({ ...listed, steam_release_status: 4 }).map((link) => link.action)).toEqual(["8JZmmF", "x9at20"]);
});

test("links skip unsafe addresses and imitations of the app stores", () => {
  const websites = sites([9, "javascript:alert(1)"], [10, "https://apps.apple.com.evil.example/x"], [1, "https://example.com"]);
  expect(gameLinks({ ...game, websites }).map((link) => link.url)).toEqual(["https://example.com"]);
});

test("recent reviews need fewer votes for the same label", () => {
  expect(reviewSummary(97, 150, true).label).toBe("75sx1S");
  expect(reviewSummary(97, 150, false).label).toBe("EkOVg+");
  expect(reviewSummary(85, 40, false).label).toBe("ZUkFtr");
  expect(reviewSummary(97, 9, true).tone).toBe("none");
});

test("English reviews replace the total only with enough of both", () => {
  const steam = { rating: 60, rating_count: 2000, localized_rating: 90, localized_rating_count: 200 };
  const record: GameRecord = { ...game, third_party_skus: [{ distributor: "steam", id: "7" }], reviews: { steam } };
  expect(steamReviews(record)).toMatchObject([{ title: "aWb+V4", rating: 90 }]);
  expect(steamReviews({ ...record, reviews: { steam: { ...steam, rating_count: 1999 } } })).toMatchObject([{ title: "8e4LiB", rating: 60 }]);
  expect(steamReviews({ ...record, steam_release_status: 4 })).toEqual([]);
  expect(showsOpenCritic({ ...game, reviews: { opencritic: { tier: 1 } }, opencritic_url: null }, 0)).toBe(false);
});

test("a full Board list or a full Board never drops anything", () => {
  const favorite: ProfileWidget = { id: "1", data: { type: "favorite_games", games: [{ game_id: "9" }] } };
  expect(toggleBoardGame([favorite], "favorite_games", "20")).toEqual([favorite]);
  expect(toggleBoardGame([favorite], "current_games", "20")?.map(({ data }) => data.type)).toEqual(["current_games", "favorite_games"]);
  const full = Array.from({ length: 10 }, (_, i): ProfileWidget => ({ id: String(i + 1), data: { type: "application", application_id: String(i + 50) } }));
  expect(toggleBoardGame(full, "played_games", "20")).toBeUndefined();
  const [emptied] = toggleBoardGame([favorite], "favorite_games", "9") ?? [];
  expect(emptied.data).toMatchObject({ games: [] });
});

test("an announcement without its own text uses the first embed", () => {
  const message = { id: "1", type: 0, content: "https://example.com/news", attachments: [],
    embeds: [{ title: "Patch 2", description: "Fixes", url: "https://example.com/news", provider: { name: "Example" } }] } as unknown as Message;
  expect(announcementParts(message)).toMatchObject({ title: "Patch 2", body: "Fixes", embed: { provider: "Example" } });
  expect(announcementParts({ ...message, content: "## Hello\nworld" })).toEqual({ title: "Hello", body: "world", embed: undefined });
});
