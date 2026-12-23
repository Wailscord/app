import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { Permissions } from "@/utils/permissions";
import { saveWebPage, webPageListed, webPageSteps, type WebPageDraft } from "./serverWebPage";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (url: string) => url }));
const id = "716803198156800000";
const draft: WebPageDraft = {
  description: "Weekly builds", discovery_splash: null,
  metadata: { primary_category_id: 1, category_ids: [2], keywords: [], emoji_discoverability_enabled: true, is_published: false, reasons_to_join: [], social_links: [], about: "" },
};

beforeEach(() => {
  emit("READY", { user: { id: "1" }, session_id: "a", auth_session_id_hash: "identity", guilds: [{ id, owner_id: "2", name: "Builders", features: ["COMMUNITY"], channels: [{ id: "8", type: 0, name: "general" }],
    description: "Weekly builds", roles: [{ id, permissions: String(Permissions.VIEW_CHANNEL | Permissions.MANAGE_GUILD) }], members: [{ user_id: "1", joined_at: "2025-01-01", roles: [] }] }] });
  request.mockImplementation(async (_method: string, _path: string, _query: unknown, body?: object) =>
    ({ status: 200, body: { ...draft.metadata, ...body } }));
});
afterEach(() => { request.mockReset(); emit("LOGOUT", null); });

test("community servers get the page only with automatic pages, and any server keeps a published one", () => {
  expect(webPageListed({ features: ["COMMUNITY"] })).toBe(false);
  expect(webPageListed({ features: ["COMMUNITY"] }, { is_published: false, automatic_pages: true })).toBe(true);
  expect(webPageListed({ features: [] }, { is_published: false, automatic_pages: true })).toBe(false);
  expect(webPageListed({ features: [] }, { is_published: true })).toBe(true);
  expect(webPageListed({ features: ["DISCOVERABLE"] })).toBe(true);
});

test("a half-written reason blocks publishing even with two complete ones", () => {
  const full = { reason: "We build together", emoji_name: "🔨" };
  const reasons = (...reasons_to_join: { reason: string; emoji_name: string | null }[]) => webPageSteps({ ...draft, metadata: { ...draft.metadata, reasons_to_join } }).reasons;
  expect(reasons(full, full, { reason: "", emoji_name: null })).toBe(true);
  expect(reasons(full)).toBe(false);
  expect(reasons(full, full, { reason: "short", emoji_name: "🔨" })).toBe(false);
  expect(reasons(full, full, { reason: "No emoji on this one", emoji_name: null })).toBe(false);
});

test("saving never publishes by itself and leaves publishing to Discord for automatic pages", async () => {
  const bodies = () => request.mock.calls.map(([method, path, , body]) => [method, path, body]);
  await saveWebPage(id, draft, { ...draft, metadata: { ...draft.metadata, category_ids: [3] } });
  expect(bodies().map(([method, path]) => `${method} ${path}`)).toEqual([
    `DELETE /guilds/${id}/discovery-categories/2`, `PUT /guilds/${id}/discovery-categories/3`, `PATCH /guilds/${id}/discovery-metadata`]);
  expect(bodies()[2][2]).toMatchObject({ is_published: false });
  request.mockClear();
  await saveWebPage(id, draft, { ...draft, metadata: { ...draft.metadata, automatic_pages: true } }, true);
  expect(bodies()[0][2]).not.toHaveProperty("is_published");
});
