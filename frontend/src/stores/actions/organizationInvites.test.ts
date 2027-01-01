import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { emit } from "../dispatcher";
import { acceptOrganizationInvite, checkCharacters, loadOrganizationInvite, useOrganizationInvites } from "./organizationInvites";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const invite = {
  code: "north", accepted: false, guild: { id: "1300000000000000000", name: "HQ" }, application: { id: "1400000000000000000", name: "Moonvale" },
  game_organization: { game_organization_id: "n", application_id: "1400000000000000000", name: "Northern Lights" },
  application_config: { display_noun: "CLAN", character_mode: 2 },
};
const shown = () => useOrganizationInvites.getState().invites.get("north");
const load = () => loadOrganizationInvite("north", () => true);

beforeEach(() => {
  vi.useFakeTimers();
  emit("READY", { user: ME, guilds: [], session_id: "local", auth_session_id_hash: "original" });
});
afterEach(() => { emit("LOGOUT", null); vi.useRealTimers(); vi.resetAllMocks(); });

test("an invite stays fresh for five minutes and turns invalid when it is gone afterwards", async () => {
  service.request.mockResolvedValue({ status: 200, body: invite });
  await load();
  await load();
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(shown()?.game_organization.name).toBe("Northern Lights");
  await vi.advanceTimersByTimeAsync(300_000);
  service.request.mockResolvedValue({ status: 404, body: {} });
  await load();
  expect(shown()).toBeNull();
});

test("overload is not retried but other server errors are, at most five times", async () => {
  service.request.mockResolvedValue({ status: 503, body: {} });
  await load();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(service.request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(240_000);
  service.request.mockResolvedValue({ status: 500, body: {} });
  await load();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(service.request).toHaveBeenCalledTimes(7);
});

test("joining needs an eligible account and only a successful join marks the invite as accepted", async () => {
  service.request.mockResolvedValue({ status: 200, body: invite });
  await load();
  service.request.mockResolvedValue({ status: 200, body: { characters: [] } });
  expect(await checkCharacters("north")).toBe("characters");
  service.request.mockResolvedValue({ status: 200, body: { game_organization_join_status: 2, game_organization_join_failure_reason: 3 } });
  await acceptOrganizationInvite("north", { id: "7", name: "Maris", eligible: true });
  expect(shown()?.accepted).toBe(false);
  service.request.mockResolvedValue({ status: 200, body: { game_organization_join_status: 1, guild_join_status: 1 } });
  await acceptOrganizationInvite("north", { id: "7", name: "Maris", eligible: true });
  expect(shown()?.accepted).toBe(true);
});
