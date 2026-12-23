import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { Message } from "@/discord/types";
import { emit } from "./dispatcher";
import { growCombo, isComboing, partyActive, updatePartySettings, usePartyMode } from "./partyMode";
import { comboAchievements, interpolate, TYPING_LEVELS } from "./partyRules";

vi.mock("./user", async (load) => ({ ...await load<typeof import("./user")>(), getCurrentUserId: () => "me" }));
vi.mock("@/platform/native", () => ({ NativeEvents: {}, AppService: {}, DiscordService: {}, proxied: (url: string) => url }));

const send = (extra: Partial<Message> = {}) => emit("MESSAGE_CREATE_OPTIMISTIC", { id: "1", channel_id: "c", author: { id: "me" }, ...extra });
const type = (times: number) => { for (let i = 0; i < times; i++) growCombo("c"); };
const combo = () => usePartyMode.getState().combos.c;

beforeEach(() => {
  vi.useFakeTimers();
  usePartyMode.setState({ ...usePartyMode.getInitialState(), unlocked: {}, combos: {}, sent: null });
  updatePartySettings({ settingsVisible: true, enabled: true });
});
afterEach(() => { updatePartySettings({ enabled: false }); vi.useRealTimers(); });

it("stays off until the party page was found", () => {
  updatePartySettings({ settingsVisible: false });
  type(6);
  expect(partyActive(usePartyMode.getState())).toBe(false);
  expect(combo()).toBeUndefined();
});

it("counts typing, loses a point a second and then starts over", () => {
  type(6);
  expect(isComboing(usePartyMode.getState(), combo())).toBe(true);
  vi.advanceTimersByTime(2000);
  expect(combo()).toEqual({ value: 4, multiplier: 1 });
  expect(isComboing(usePartyMode.getState(), combo())).toBe(false);
  vi.advanceTimersByTime(6000);
  expect(combo()).toEqual({ value: 0, multiplier: 1 });
});

it("raises the multiplier with each message up to seven and drops it after an empty one", () => {
  for (let i = 0; i < 9; i++) { type(5); send(); }
  expect(combo()).toEqual({ value: 0, multiplier: 7 });
  expect(usePartyMode.getState().sent?.score).toBe(35);
  expect(usePartyMode.getState().unlocked).toMatchObject({ 4: expect.any(Number), 7: expect.any(Number) });
  send();
  expect(combo().multiplier).toBe(1);
});

it("keeps other people's messages out of the combo", () => {
  type(5);
  emit("MESSAGE_CREATE_OPTIMISTIC", { id: "2", channel_id: "c", author: { id: "them" } });
  expect(combo()).toEqual({ value: 5, multiplier: 1 });
});

it("gives score achievements only for the exact score", () => {
  expect(comboAchievements({ value: 86, multiplier: 5 })).toContain(8);
  expect(comboAchievements({ value: 87, multiplier: 5 })).not.toContain(8);
  expect(comboAchievements({ value: 64, multiplier: 1 })).toEqual([16]);
});

it("scales the shake between levels", () => {
  expect(interpolate(0, TYPING_LEVELS)).toBe(0);
  expect(interpolate(75, TYPING_LEVELS)).toBeCloseTo(1.5);
  expect(interpolate(99999, TYPING_LEVELS)).toBe(16);
});
