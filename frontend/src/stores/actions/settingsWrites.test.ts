import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { cancelRoleMembership, loadRoleMembership, restartRoleMembership, type RoleMembership } from "@/views/settings/roleMembershipData";
import { emit } from "../dispatcher";
import { AccountFlags, useUserGuildSettingsStore } from "../userGuildSettings";
import { setNewNotifications } from "./notificationSettings";
import { privatePanelSession } from "./privatePanelSession";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url, isMock: true }));

beforeEach(() => {
  service.request.mockReset().mockResolvedValue({ status: 200, body: {} });
  emit("READY", buildSnapshot(createState()));
});
afterEach(() => { emit("LOGOUT", {}); });

test("the unread setting changes one account flag and keeps the others", async () => {
  emit("NOTIFICATION_SETTINGS_UPDATE", { flags: 1 });
  await setNewNotifications(true);
  expect(service.request.mock.calls[0].slice(0, 2)).toEqual(["PATCH", "/users/@me/notification-settings"]);
  expect(service.request.mock.calls[0][3]).toEqual({ flags: 1 | AccountFlags.USE_NEW_NOTIFICATIONS });
  expect(useUserGuildSettingsStore.getState().accountFlags).toBe(1 | AccountFlags.USE_NEW_NOTIFICATIONS);
});

const subscription = { id: "30", type: 2, status: 3, currency: "eur", items: [{ id: "31", plan_id: "32", quantity: 1 }], current_period_start: "", current_period_end: "" } as RoleMembership["subscription"];
const listing = { id: "33", subscription_plans: [{ id: "32", price: 500 }] };

test("a server role restarts with the expected price of its own plan", async () => {
  const session = privatePanelSession(() => true);
  service.request.mockResolvedValueOnce({ status: 200, body: { id: "34", guild_id: "35", subscription_listings: [{ id: "36", subscription_plans: [{ id: "37", price: 900 }] }, listing] } });
  const membership = await loadRoleMembership(session, subscription);
  expect(service.request.mock.calls[0][1]).toBe("/subscription-plans/32/guild-role-subscription-group-listing");
  if (!membership) throw new Error("No membership");
  await restartRoleMembership(session, membership);
  const [method, path, , body] = service.request.mock.calls[1];
  expect([method, path]).toEqual(["PATCH", "/users/@me/billing/subscriptions/30"]);
  expect(body).toMatchObject({ status: 1, expected_invoice_price: { amount: 0, currency: "eur" }, expected_renewal_price: { amount: 500, currency: "eur" } });
});

test("a role membership opened by a previous account is never canceled", async () => {
  const session = privatePanelSession(() => true);
  emit("LOGOUT", {});
  await expect(cancelRoleMembership(session, { subscription } as RoleMembership)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

