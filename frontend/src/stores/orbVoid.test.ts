import { afterEach, beforeEach, expect, test, vi } from "vitest";

const api = vi.hoisted(() => vi.fn());
vi.mock("./actions/messages", async (original) => ({ ...await original<object>(), api }));
vi.mock("./user", async (original) => ({ ...await original<object>(), getCurrentUserId: () => "1" }));

const { acceptVoid, flushVoid, openVoidStore, setVoidTiers, spendOrb, useOrbVoid, voidBalance, voidTotal } = await import("./orbVoid");
const { DiscordAPIError } = await import("./actions/messages");
const { emit } = await import("./dispatcher");

const state = (balance: number, total_burned: number) => ({ snapshot: { balance, total_burned }, eligible: true, max_batch_quantity: 3 });
const posts = () => api.mock.calls.filter(([method]) => method === "POST").map(([, , body]) => body);
const totals = () => [voidBalance(useOrbVoid.getState()), voidTotal(useOrbVoid.getState())];

beforeEach(() => {
  vi.useFakeTimers();
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); vi.unstubAllGlobals(); api.mockReset(); });

async function open(balance = 10, burned = 5) {
  api.mockResolvedValueOnce(state(balance, burned));
  const close = openVoidStore();
  await vi.advanceTimersByTimeAsync(0);
  acceptVoid();
  return close;
}

test("nothing is spent before the terms are accepted", async () => {
  api.mockResolvedValueOnce(state(10, 5));
  openVoidStore();
  await vi.advanceTimersByTimeAsync(0);
  expect(spendOrb()).toBeUndefined();
  expect(totals()).toEqual([10, 5]);
});

test("clicks are sent together and the limit and balance hold", async () => {
  await open(2);
  expect([spendOrb(), spendOrb(), spendOrb()]).toEqual([6, 7, undefined]);
  expect(totals()).toEqual([0, 7]);
  expect(posts()).toEqual([]);
  api.mockResolvedValueOnce({ snapshot: { balance: 0, total_burned: 7 } });
  await vi.advanceTimersByTimeAsync(5000);
  expect(posts()).toMatchObject([{ quantity: 2 }]);
  expect(totals()).toEqual([0, 7]);
});

test("a lost answer is retried with the same id, so Orbs aren't taken twice", async () => {
  await open();
  spendOrb();
  api.mockRejectedValueOnce(new DiscordAPIError(503, {}));
  flushVoid();
  await vi.advanceTimersByTimeAsync(0);
  api.mockResolvedValueOnce({ snapshot: { balance: 9, total_burned: 6 } });
  await vi.advanceTimersByTimeAsync(1000);
  const [first, second] = posts();
  expect(second).toEqual(first);
  expect(totals()).toEqual([9, 6]);
});

test("a refused batch is dropped and the real balance is shown", async () => {
  await open();
  spendOrb();
  api.mockRejectedValueOnce(new DiscordAPIError(400, {})).mockResolvedValueOnce(state(10, 5));
  flushVoid();
  await vi.advanceTimersByTimeAsync(0);
  expect(totals()).toEqual([10, 5]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(posts()).toHaveLength(1);
});

test("reaching a badge tier sends at once", async () => {
  await open();
  setVoidTiers([{ name: "I", threshold: 6 }]);
  api.mockResolvedValueOnce({ snapshot: { balance: 9, total_burned: 6 } });
  spendOrb();
  expect(posts()).toMatchObject([{ quantity: 1 }]);
});
