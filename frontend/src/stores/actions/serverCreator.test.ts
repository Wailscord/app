import { afterEach, assert, expect, test, vi } from "vitest";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { creatorAccess, loadCreatorRestrictions, ownershipPending, rememberCreatorOnboarding } from "./serverCreatorAccess";
import { creatorSession, loadCreatorData, shopPreview } from "./serverCreatorData";
import { uploadProductFiles } from "./serverProductFiles";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), startProductFile: vi.fn(), writeProductFile: vi.fn(), cancelProductFile: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: false, proxied: (s: string) => s, errorText: String }));
const id = "716803198156800000";
const enabled = "CREATOR_MONETIZABLE", restricted = "CREATOR_MONETIZABLE_RESTRICTED";
const app = { id: "10", type: 4, guild_id: id };
const ok = (body: unknown) => ({ status: 200, body });
function ready(features: string[], owner = false, grant = P.ADMINISTRATOR, country = "NL", store?: string) {
  emit("READY", { user: { id: "1", username: "merchant", store_country: store && { country: store } }, session_id: "desktop",
    country_code: country, auth_session_id_hash: "account", guilds: [{ id, owner_id: owner ? "1" : "2", name: "Shop", features,
      roles: [{ id, name: "@everyone", permissions: String(P.VIEW_CHANNEL | grant), position: 0 }], emojis: [],
      members: [{ user_id: "1", roles: [], joined_at: "2026-01-01" }] }] });
}
function open() {
  const access = creatorAccess(id);
  assert(access);
  return creatorSession(id, "subscriptions", access, () => true);
}
afterEach(() => { vi.resetAllMocks(); emit("LOGOUT", {}); });

test("creator entry needs current admin rights and an existing program or an eligible community owner", () => {
  ready([enabled], false, P.MANAGE_GUILD);
  expect(creatorAccess(id, true)).toBeUndefined();
  ready([enabled]);
  expect(creatorAccess(id)).toMatchObject({ owner: false, products: false, subscriptions: true, promo: true });
  ready([enabled, "GUILD_PRODUCTS"]);
  expect(creatorAccess(id)?.products).toBe(true);
  ready(["CREATOR_MONETIZABLE_PROVISIONAL", "COMMUNITY", "CREATOR_MONETIZABLE_DISABLED"], true);
  expect(creatorAccess(id, true)).toBeUndefined();
  ready(["COMMUNITY"], true, P.ADMINISTRATOR, "US", "NL");
  expect(creatorAccess(id, true)).toBeUndefined();
  ready(["COMMUNITY"], true, P.ADMINISTRATOR, "NL", "US");
  expect(creatorAccess(id, true)).toMatchObject({ enabled: false, products: false, promo: false, subscriptions: true });
  rememberCreatorOnboarding(id);
  expect(creatorAccess(id)?.subscriptions).toBe(true);
});

test("a restricted admin waits for the current READY's decision, not a prior login's unrestricted reply", async () => {
  ready([enabled, restricted]);
  expect(creatorAccess(id)).toBeUndefined();
  let release!: () => void;
  const read = new Promise((resolve) => { release = () => resolve(ok({ restrictions: [] })); });
  service.request.mockReturnValueOnce(read);
  const old = loadCreatorRestrictions(id);
  await vi.waitFor(() => expect(service.request).toHaveBeenCalledOnce());
  ready([enabled, restricted]);
  release();
  await expect(old).rejects.toMatchObject({ name: "AbortError" });
  expect(creatorAccess(id)).toBeUndefined();
  service.request.mockResolvedValueOnce(ok({ restrictions: ["NEW_PURCHASES_DISABLED"] }));
  await loadCreatorRestrictions(id);
  expect(creatorAccess(id)?.readOnly).toBe(false);
  ready([enabled, restricted], true);
  service.request.mockResolvedValueOnce(ok({ restrictions: ["SETTINGS_READ_ONLY"] }));
  await loadCreatorRestrictions(id);
  expect(creatorAccess(id)?.readOnly).toBe(true);
  await expect(open().request("PATCH", `/guilds/${id}/role-subscriptions/settings`, {})).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).toHaveBeenCalledTimes(3);
});

test("only the pending owner can finish handover and no general editor writes are enabled", async () => {
  const path = `/guilds/${id}/creator-monetization/ownership-transfer/onboarding`;
  ready([enabled, ownershipPending], true);
  const session = open();
  await expect(session.request("PATCH", `/guilds/${id}/role-subscriptions/settings`, {})).rejects.toMatchObject({ name: "AbortError" });
  service.requestWithOptions.mockResolvedValueOnce(ok(null));
  await session.request("POST", path, { team_id: "24" });
  expect(service.requestWithOptions).toHaveBeenCalledWith("POST", path, null, { team_id: "24" }, expect.objectContaining({
    creator: { guild: id, account: "1", session: "desktop" },
  }));
  emit("GUILD_UPDATE", { id, owner_id: "2" });
  await expect(session.request("POST", path, { team_id: "24" })).rejects.toMatchObject({ name: "AbortError" });
  await expect(open().request("GET", "/teams")).rejects.toMatchObject({ name: "AbortError" });
  expect(service.requestWithOptions).toHaveBeenCalledOnce();
  expect(service.request).not.toHaveBeenCalled();
});

test("rejects foreign seller records and previews incomplete drafts locally without billing data", async () => {
  ready([enabled, "COMMUNITY", "ROLE_SUBSCRIPTIONS_ENABLED"]);
  const session = open();
  service.requestWithOptions.mockResolvedValueOnce(ok([{ ...app, guild_id: "42" }]));
  await expect(loadCreatorData(session, id, "products")).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  const draft = { id: "11", guild_id: id, application_id: app.id, attachments_count: 0, published: false, price_tier: null };
  const live = { ...draft, id: "12", published: true, price_tier: 299, name: "Album", description: "Photos" };
  service.requestWithOptions.mockResolvedValue(ok([app]));
  let listings = [draft, live];
  service.request.mockImplementation((_m, path: string) => ok(path.endsWith("/products/listings") ? { listings } : path.endsWith("/settings") ? { guild_id: id } : []));
  const data = await loadCreatorData(session, id, "products");
  expect(data.products).toEqual(listings);
  const guild = getGuild(id);
  assert(guild);
  const preview = await shopPreview(session, guild, "products", data);
  expect(preview.products).toMatchObject([{ ...draft, price_tier: 0, name: "No title yet", description: "Empty Description", price: null }, live]);
  expect(data.products[0]).not.toHaveProperty("name");
  expect(preview.roles.subscriptions).toEqual([]);
  expect(preview).not.toHaveProperty("application");
  expect(service.request.mock.calls.every(([, path]) => !path.includes("billing"))).toBe(true);
  listings = [{ ...draft, application_id: "99" }];
  await expect(loadCreatorData(session, id, "products")).rejects.toThrow();
});

test("file transfer returns a storage key only on the last chunk and aborts when access is revoked", async () => {
  ready([enabled, "COMMUNITY"]);
  const size = 1 << 20;
  const file = new File([new Uint8Array(size + 1)], "book.pdf");
  service.startProductFile.mockResolvedValue("handle");
  service.writeProductFile.mockResolvedValueOnce("").mockResolvedValueOnce("key/book.pdf");
  const session = open();
  await expect(uploadProductFiles(id, [file], session, session.assertCurrent)).resolves.toEqual([
    { id: "0", filename: file.name, uploaded_filename: "key/book.pdf" },
  ]);
  expect(service.writeProductFile.mock.calls.map(([handle, offset]) => [handle, offset])).toEqual([["handle", 0], ["handle", size]]);
  const revoke = () => emit("GUILD_UPDATE", { id, features: ["CREATOR_MONETIZABLE_DISABLED"] });
  service.writeProductFile.mockResolvedValueOnce("");
  await expect(uploadProductFiles(id, [file], session, session.assertCurrent, undefined, revoke)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.writeProductFile).toHaveBeenCalledTimes(3);
  expect(service.cancelProductFile).toHaveBeenCalledWith("handle");
});
