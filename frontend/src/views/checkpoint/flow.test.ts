import { afterEach, assert, expect, test, vi } from "vitest";
import { checkpointFixture } from "@/platform/mock/checkpoint";
import { tour } from "./flow";
import { enter, remember, resume } from "./progress";
import { parseRecap } from "./recap";
import { initialCharacter } from "./traits";

function local() {
  const items = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value), removeItem: (key: string) => items.delete(key) });
  return items;
}
afterEach(() => vi.unstubAllGlobals());

const screens = (variant: string) => tour(parseRecap(checkpointFixture(variant))).map(page =>
  page.kind === "stats" ? page.screen : page.kind === "edit" ? page.trait : page.kind);

test("no personal response cannot open personal results or a stats share", () => {
  const global = screens("global");
  expect(global.slice(0, 6)).toEqual(["home", "introduction", "voice", "face", "messages", "outfit"]);
  expect(global.slice(-4)).toEqual(["game_time", "aura", "finalize", "summary"]);
  expect(global).not.toContain("sidekick");
  expect(global).not.toContain("top_server");
  expect(screens("zero").filter(screen => screen.endsWith("_intro")))
    .toEqual(["voice_intro", "messages_intro", "servers_intro", "emoji_intro", "games_intro"]);
  expect(screens("personal").slice(-7)).toEqual(["squad_transition", "squad", "sidekick", "sidekick_leave", "finalize", "summary", "share"]);
});

test("an absent rank is not a fabricated personal ranking; corrupt recap and equipment responses fail closed", () => {
  const data = checkpointFixture("personal");
  assert(data.stats);
  data.stats.voice.total_voice_minutes_percentile = null;
  expect(parseRecap(data).stats?.voice.total_voice_minutes_percentile).toBeNull();
  expect(() => parseRecap({ ...data, character: { ...initialCharacter(), base: 0 } })).toThrow();
  expect(() => parseRecap({ ...data, global_stats: { voice: data.global_stats.voice } })).toThrow();
  data.stats.voice.total_voice_minutes_percentile = 101;
  expect(() => parseRecap(data)).toThrow();
  data.stats.voice.total_voice_minutes_percentile = 98;
  data.stats.messages.num_messages_sent = -1;
  expect(() => parseRecap(data)).toThrow();
});

test("chapter and deliberate none selections survive reopening, never contact data, stats or invalid equipment", () => {
  const storage = local();
  const data = checkpointFixture("personal");
  const pages = tour(data);
  const shoes = pages.find(page => page.kind === "edit" && page.trait === "shoes");
  assert(shoes);
  remember("10", shoes, { shoes: 0, hat: 999 });
  expect([...storage.values()].map(item => JSON.parse(item))).toEqual([{ stage: "emoji", selectedCharacterTraits: { shoes: 0, hat: 999 } }]);
  const { index, choices } = resume("10", pages, data, true);
  expect(pages[index]).toMatchObject({ kind: "stats", screen: "emoji" });
  expect(enter(shoes, choices, data, true)).toEqual({ shoes: 0 });
  expect(resume("11", pages, data, true)).toEqual({ index: 0, choices: {} });
  const saved = { ...data, character: initialCharacter() };
  expect(resume("10", pages, saved, false)).toEqual({ index: pages.findIndex(page => page.kind === "summary"), choices: saved.character });
});

test("a chapter removed by a privacy change cannot restore access to contacts or share", () => {
  local();
  const data = checkpointFixture("global");
  const pages = tour(data);
  remember("10", { kind: "stats", chapter: "friends", screen: "sidekick" }, { base: 1 });
  expect(resume("10", pages, data, false).index).toBe(0);
  remember("10", { kind: "summary", chapter: "summary" }, { face: 1 });
  expect(resume("10", pages, data, false).index).toBe(0);
});
