import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fetchProfileItem } from "@/stores/actions/shop";
import { emit } from "@/stores/dispatcher";
import { watchProfileItem } from "./profileItems";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
const frame = { type: 3, sku_id: "113", layers: [{ id: "stars" }] };
const product = { sku_id: "113", type: 3, name: "Starlight", items: [frame] };
const shown = () => true;
let now = 0;
beforeEach(() => {
  now += 86_400_000;
  vi.useFakeTimers({ now });
  emit("READY", { user: { id: "1" }, guilds: [], session_id: "s", auth_session_id_hash: "account" });
  service.request.mockReset().mockResolvedValue({ status: 200, body: product });
});
afterEach(() => { emit("LOGOUT", null); vi.useRealTimers(); });

test("art reads only the referenced product and rejects cross-SKU, bundle and wrong-slot substitutions", async () => {
  const signal = new AbortController().signal;
  await expect(fetchProfileItem("113", signal)).resolves.toEqual(frame);
  expect(service.request.mock.calls).toEqual([["GET", "/collectibles-products/113", { locale: ["en-US"] }, undefined]]);
  for (const patch of [{ sku_id: "114" }, { type: 1000 }, { items: [{ ...frame, sku_id: "114" }] },
    { items: [{ ...frame, type: 1 }] }, { type: 2, items: [{ ...frame, type: 2 }] }]) {
    service.request.mockResolvedValueOnce({ status: 200, body: { ...product, ...patch } });
    await expect(fetchProfileItem("113", signal)).rejects.toThrow();
  }
});

test("a visible sibling keeps its layer lookup alive, but an unmounted or unreadable embed never starts one", async () => {
  watchProfileItem("111", shown)?.();
  let visible = true;
  watchProfileItem("112", () => visible);
  watchProfileItem("113", shown)?.();
  watchProfileItem("113", () => visible);
  watchProfileItem("113", shown);
  watchProfileItem("../other", shown);
  visible = false;
  await vi.advanceTimersByTimeAsync(0);
  watchProfileItem("113", shown);
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request.mock.calls.map(([, path]) => path)).toEqual(["/collectibles-products/113"]);
});

test.each(["hidden", "replaced", "disconnected"])("discard a late result when the profile is %s", async (reason) => {
  let visible = true;
  let resolve: (value: unknown) => void = () => { throw new Error("Missing product request"); };
  service.request.mockReturnValueOnce(new Promise((finish) => { resolve = finish; }));
  watchProfileItem("113", () => visible);
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request).toHaveBeenCalledOnce();
  if (reason === "hidden") visible = false;
  if (reason === "replaced") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  if (reason === "disconnected") emit("CONNECTION_CLOSED", {});
  resolve({ status: 200, body: product });
  await vi.advanceTimersByTimeAsync(0);
  watchProfileItem("113", shown);
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("failed metadata backs off, then a later view retries without polling", async () => {
  service.request.mockResolvedValueOnce({ status: 404, body: {} }).mockResolvedValueOnce({ status: 404, body: {} });
  for (const [index, delay] of [10_000, 20_000].entries()) {
    watchProfileItem("113", shown);
    await vi.advanceTimersByTimeAsync(delay - 1);
    watchProfileItem("113", shown);
    await vi.advanceTimersByTimeAsync(1);
    expect(service.request).toHaveBeenCalledTimes(index + 1);
  }
  watchProfileItem("113", shown);
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request).toHaveBeenCalledTimes(3);
});
