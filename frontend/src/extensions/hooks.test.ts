import { afterEach, expect, test, vi } from "vitest";
import type { HookName, Hooks, Unsubscribe } from "./api";
import { addHook, applyHooks, onHookChange } from "./hooks";

const removals: Unsubscribe[] = [];
const add = <N extends HookName>(name: N, fn: Hooks[N], order?: number) => { removals.push(addHook("test", name, fn, order)); };
afterEach(() => { for (const remove of removals.splice(0)) remove(); });

test("hooks run by order and see the result of the one before", () => {
  const seen: boolean[] = [];
  add("link.confirm", (ask) => { seen.push(ask); return !ask; }, 1);
  add("link.confirm", (ask, { url }) => { seen.push(ask); return ask && url !== "https://a.example/"; });
  expect(applyHooks("link.confirm", true, { url: "https://a.example/" })).toBe(true);
  expect(seen).toEqual([true, false]);
});

test("a hook that throws keeps the value", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  add("link.confirm", () => { throw new Error("broken"); });
  add("link.confirm", (ask) => !ask);
  expect(applyHooks("link.confirm", true, { url: "" })).toBe(false);
  expect(log).toHaveBeenCalledOnce();
  log.mockRestore();
});

test("a promise is settled before the next hook, and a rejected one keeps the value", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const context = { channelId: "1", item: { kind: "user" as const, id: "2" } };
  add("composer.drop", async (text) => `${text}b`);
  add("composer.drop", async () => { throw new Error("broken"); });
  add("composer.drop", (text) => `${text}c`);
  await expect(applyHooks("composer.drop", "a", context)).resolves.toBe("abc");
  log.mockRestore();
});

test("adding and removing a hook updates its users", () => {
  const changed = vi.fn();
  const stop = onHookChange(changed);
  const remove = addHook("test", "link.confirm", () => false);
  expect(applyHooks("link.confirm", true, { url: "" })).toBe(false);
  remove();
  expect(applyHooks("link.confirm", true, { url: "" })).toBe(true);
  expect(changed).toHaveBeenCalledTimes(2);
  stop();
});

test("a hook that returns nothing, another type or a promise is skipped", () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const wrong = [
    addHook("a", "accounts.limit", () => undefined as never),
    addHook("b", "accounts.limit", () => "9" as never),
    addHook("c", "accounts.limit", (async () => 9) as never),
  ];
  expect(applyHooks("accounts.limit", 5)).toBe(5);
  expect(error).toHaveBeenCalledTimes(3);
  for (const remove of wrong) remove();
  const device = addHook("d", "status.device", () => undefined);
  expect(applyHooks("status.device", "mobile", { userId: "1", status: "online", clients: {} })).toBeUndefined();
  device();
  error.mockRestore();
});
