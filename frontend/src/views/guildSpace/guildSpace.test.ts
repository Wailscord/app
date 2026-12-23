import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GuildSpace } from "@/discord/guildSpace";
import type { APIResponse } from "@/platform/types";
import { ME } from "@/platform/mock/fixtures/users";
import { emit } from "@/stores/dispatcher";
import { useUserStore } from "@/stores/user";
import { normalizeGuildSpacePowerups } from "@/stores/actions/guildSpace";
import { beginGuildSpaceEdit, changeGuildSpaceDraft, getGuildSpace, guildSpaceEntry, hydrateGuildSpace,
  loadGuildSpace, loadGuildSpaceCatalog, saveGuildSpace, saveGuildSpaceSettings } from "@/stores/guildSpace";

const service = vi.hoisted(() => ({ request: vi.fn(), manager: true }));
vi.mock("@/platform/native", () => ({ DiscordService: service }));
vi.mock("@/stores/permission", () => ({ can: () => service.manager }));
const original: GuildSpace = { guild_id: "guild", channel_id: "channel", header: { custom_banner_hash: null }, widgets: [
  { id: "widget", type: "future", position: { column: 0, order: 0 }, config: { type: "future", text: "original" }, requires_hydration: true },
] };
function response<T>(body: T, status = 200): APIResponse<T> { return { status, body }; }
function pending<T>() {
  let finish: (value: T) => void = () => { throw new Error("Uninitialized request"); };
  const promise = new Promise<T>((resolve) => { finish = resolve; });
  return { promise, finish };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  service.request.mockReset();
  service.manager = true;
  emit("READY", { user: ME, guilds: [] });
});
afterEach(() => { emit("LOGOUT", null); vi.useRealTimers(); vi.unstubAllGlobals(); });

test("powerup normalization retains category, assets, cooldown and cumulative dependency features", () => {
  const powerups = normalizeGuildSpacePowerups([
    { summary: "First level", powerup_metadata: { category_type: "level" }, sku: { id: "one", powerup_metadata: {
      boost_price: 2, guild_features: { additional_emoji_slots: 10, additional_sound_slots: 2, additional_sticker_slots: 1, features: ["ONE"] },
    } } },
    { summary: "Second level", powerup_metadata: { category_type: "level", deactivation_cooldown_period_days: 7 }, sku: { id: "two", dependent_sku_id: "one", powerup_metadata: {
      boost_price: 3, guild_features: { additional_emoji_slots: 20, additional_sound_slots: 3, additional_sticker_slots: 2, features: ["TWO"] },
    } } },
    { summary: "Whiteboard", description: "Board", powerup_metadata: { category_type: "perk", static_image_url: "static", animated_image_url: "animated", store_removal_date: "2026-12-30" },
      sku: { id: "board", dependent_sku_id: "two", powerup_metadata: { boost_price: 4 } } },
  ]);
  expect(powerups.get("two")).toMatchObject({ type: "level", dependencies: ["one"], deactivationCooldownPeriodDays: 7,
    features: { total_emoji_slots: 80, total_sound_slots: 13, total_sticker_slots: 8, features: ["TWO"] } });
  expect(powerups.get("board")).toMatchObject({ type: "perk", description: "Board", cost: 4, dependencies: ["two"],
    staticImageUrl: "static", animatedImageUrl: "animated", storeRemovalDate: "2026-12-30" });
});
test("404 exposes a missing-space draft without inventing a channel", async () => {
  service.request.mockResolvedValueOnce(response({ message: "not found" }, 404));
  expect(await loadGuildSpace("guild")).toEqual({ guild_id: "guild", header: { custom_banner_hash: null }, widgets: [] });
  expect(guildSpaceEntry("guild").missing).toBe(true);
  expect(getGuildSpace("guild")?.channel_id).toBeUndefined();
});
test("concurrent cached loads share the request and return the saved channel", async () => {
  const request = pending<APIResponse<GuildSpace>>();
  service.request.mockReturnValueOnce(request.promise);
  const first = loadGuildSpace("guild");
  const second = loadGuildSpace("guild");
  request.finish(response(original));
  expect(await first).toEqual(original);
  expect(await second).toEqual(original);
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(getGuildSpace("guild")?.channel_id).toBe("channel");
});
test("a forced newer request supersedes an earlier response and its caller", async () => {
  const first = pending<APIResponse<GuildSpace>>();
  service.request.mockReturnValueOnce(first.promise).mockResolvedValueOnce(response({ ...original, channel_id: "new" }));
  const previous = loadGuildSpace("guild");
  const rejected = expect(previous).rejects.toMatchObject({ name: "AbortError" });
  await loadGuildSpace("guild", true);
  first.finish(response(original));
  await rejected;
  expect(getGuildSpace("guild")?.channel_id).toBe("new");
});
test("logout and a new account reject old space and catalog responses", async () => {
  const first = pending<APIResponse<GuildSpace>>();
  const catalog = pending<APIResponse<{ widgets: [] }>>();
  service.request.mockReturnValueOnce(first.promise).mockReturnValueOnce(catalog.promise);
  const spaceRequest = loadGuildSpace("guild");
  const catalogRequest = loadGuildSpaceCatalog("guild");
  const spaceRejected = expect(spaceRequest).rejects.toMatchObject({ name: "AbortError" });
  const catalogRejected = expect(catalogRequest).rejects.toMatchObject({ name: "AbortError" });
  emit("LOGOUT", null);
  emit("READY", { user: { ...ME, id: "other-account" }, guilds: [] });
  first.finish(response(original));
  catalog.finish(response({ widgets: [] }));
  await Promise.all([spaceRejected, catalogRejected]);
  expect(getGuildSpace("guild")).toBeUndefined();
  expect(guildSpaceEntry("guild").catalog).toBeUndefined();
});
test("missing hydration retries exactly three attempts and preserves successful forced refresh data", async () => {
  service.request.mockResolvedValueOnce(response(original));
  await loadGuildSpace("guild");
  service.request.mockResolvedValue(response({ widgets: [] }));
  await hydrateGuildSpace("guild");
  await vi.advanceTimersByTimeAsync(1000);
  await vi.advanceTimersByTimeAsync(2000);
  expect(guildSpaceEntry("guild").hydration.get("widget")?.status).toBe("error");
  expect(service.request.mock.calls.filter((call) => String(call[1]).endsWith("/hydrate"))).toHaveLength(3);
  service.request.mockResolvedValueOnce(response({ widgets: [{ id: "widget", data: { score: 7 } }] }));
  await hydrateGuildSpace("guild", true);
  service.request.mockResolvedValueOnce(response({ message: "failed" }, 500));
  await hydrateGuildSpace("guild", true);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(guildSpaceEntry("guild").hydration.get("widget")).toEqual({ status: "success", data: { score: 7 } });
});
test("failed save retains the edited draft and a successful retry uses the server channel and clears edits", async () => {
  service.request.mockResolvedValueOnce(response(original));
  await loadGuildSpace("guild");
  beginGuildSpaceEdit("guild");
  changeGuildSpaceDraft("guild", (draft) => ({ ...draft, header: { ...draft.header, custom_banner: null } }));
  service.request.mockResolvedValueOnce(response({ message: "failed", errors: { widgets: { 0: { config: { _errors: [{ message: "invalid" }] } } } } }, 400));
  expect(await saveGuildSpace("guild")).toBe(false);
  expect(guildSpaceEntry("guild").draft?.header.custom_banner).toBeNull();
  expect(guildSpaceEntry("guild").saveError).toBe("invalid");
  service.request.mockResolvedValueOnce(response({ ...original, channel_id: "authoritative" }));
  expect(await saveGuildSpace("guild")).toBe(true);
  expect(getGuildSpace("guild")?.channel_id).toBe("authoritative");
  expect(guildSpaceEntry("guild").draft).toBeUndefined();
});
test("permission loss discards drafts and rejects both configuration writes", async () => {
  service.request.mockResolvedValueOnce(response(original));
  await loadGuildSpace("guild");
  beginGuildSpaceEdit("guild");
  expect(guildSpaceEntry("guild").draft).toBeDefined();
  service.manager = false;
  useUserStore.setState((state) => ({ v: state.v + 1 }));
  expect(guildSpaceEntry("guild").draft).toBeUndefined();
  expect(await saveGuildSpace("guild")).toBe(false);
  await expect(saveGuildSpaceSettings("guild", { publish_status: 1 })).rejects.toThrow();
  expect(service.request.mock.calls.filter((call) => call[0] !== "GET")).toEqual([]);
});
test("late hydration cannot restore data after a saved layout replacement", async () => {
  service.request.mockResolvedValueOnce(response(original));
  await loadGuildSpace("guild");
  const hydration = pending<APIResponse<{ widgets: { id: string; data: unknown }[] }>>();
  service.request.mockReturnValueOnce(hydration.promise);
  const oldHydration = hydrateGuildSpace("guild");
  beginGuildSpaceEdit("guild");
  service.request.mockResolvedValueOnce(response({ ...original, widgets: [] }));
  await saveGuildSpace("guild");
  hydration.finish(response({ widgets: [{ id: "widget", data: { stale: true } }] }));
  await oldHydration;
  expect(guildSpaceEntry("guild").hydration.size).toBe(0);
  expect(getGuildSpace("guild")?.widgets).toEqual([]);
});
test("an in-flight save cannot populate the next account cache", async () => {
  service.request.mockResolvedValueOnce(response(original));
  await loadGuildSpace("guild");
  beginGuildSpaceEdit("guild");
  const put = pending<APIResponse<GuildSpace>>();
  service.request.mockReturnValueOnce(put.promise);
  const saving = saveGuildSpace("guild");
  emit("LOGOUT", null);
  emit("READY", { user: { ...ME, id: "other-account" }, guilds: [] });
  put.finish(response(original));
  expect(await saving).toBe(false);
  expect(getGuildSpace("guild")).toBeUndefined();
});
