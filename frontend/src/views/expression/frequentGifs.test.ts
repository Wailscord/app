import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { frequentGifs, recordGifUse } from "./frequentGifs";

vi.mock("@/platform/native", () => ({ isMock: true, AppService: {}, DiscordService: {} }));

const NOW = Date.UTC(2026, 11, 22);
const gif = (id: number) => ({ url: `https://klipy.com/gifs/item-${id}`, src: `https://static.klipy.com/item-${id}.webp`, width: 100, height: 80 });

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key),
  });
  emit("READY", { user: { id: "1" }, guilds: [] });
});
afterEach(() => vi.unstubAllGlobals());

test("the most used GIFs come first, limited to six", () => {
  for (let id = 0; id < 8; id++) recordGifUse(gif(id), NOW);
  recordGifUse(gif(7), NOW);
  const urls = frequentGifs(NOW).map(({ url }) => url);
  expect(urls).toHaveLength(6);
  expect(urls[0]).toBe(gif(7).url);
});

test("a favourite survives a long run of single uses, and another account starts empty", () => {
  for (let i = 0; i < 3; i++) recordGifUse(gif(500), NOW);
  for (let id = 0; id < 70; id++) recordGifUse(gif(id), NOW);
  expect(frequentGifs(NOW)[0].url).toBe(gif(500).url);
  expect(Object.keys(JSON.parse(localStorage.getItem("FrequentGIFStore:1") ?? "").gifs)).toHaveLength(60);
  emit("READY", { user: { id: "2" }, guilds: [] });
  expect(frequentGifs(NOW)).toEqual([]);
});
