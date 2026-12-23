import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import "../index";
import { banMembers, canBanListed, selectMembers, useBulkBanPending, useSelectedMembers } from "./bulkBan";
import { reviewRaidReport } from "./reportRaid";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: service, AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) }, proxied: (url: string) => url,
}));

const guildId = "100";
function ready(permissions: bigint, guild: object = {}) {
  emit("READY", { user: ME, session_id: "s", auth_session_id_hash: "h", guilds: [{
    id: guildId, name: "Community", owner_id: "9", features: ["COMMUNITY"], members: [{ user_id: ME.id, roles: ["101"] }], ...guild,
    roles: [{ id: guildId, permissions: "0", position: 0 }, { id: "101", permissions: String(permissions), position: 5 }, { id: "102", permissions: "0", position: 3 }, { id: "103", permissions: "0", position: 5 }],
  }] });
}
const Status = () => `${useSelectedMembers(guildId).size} selected, ${useBulkBanPending(guildId) ? "pending" : "idle"}`;
const status = () => renderToStaticMarkup(createElement(Status));
const calls = () => [...service.request.mock.calls, ...service.requestWithOptions.mock.calls];

beforeEach(() => {
  vi.spyOn(React, "useSyncExternalStore").mockImplementation((_, snapshot) => snapshot());
  service.request.mockReset().mockResolvedValue({ status: 204, body: null });
  service.requestWithOptions.mockReset().mockResolvedValue({ status: 200, body: {} });
  ready(P.MANAGE_GUILD | P.BAN_MEMBERS);
});

test("only members below the moderator's highest role can be picked", () => {
  expect(canBanListed(guildId, "50", ["102"])).toBe(true);
  expect(canBanListed(guildId, "50", ["103"])).toBe(false);
  expect(canBanListed(guildId, "9", [])).toBe(false);
  expect(canBanListed(guildId, ME.id, [])).toBe(false);
});

test("a bulk ban stays pending until Discord reports the result", async () => {
  selectMembers(guildId, ["50", "51"]);
  await banMembers(guildId, ["50", "51"], 3600, "Raid");
  expect(calls()[0].slice(0, 2)).toEqual(["POST", `/guilds/${guildId}/bulk-ban/v2`]);
  expect(JSON.stringify(calls()[0])).toContain('"user_ids":["50","51"],"delete_message_seconds":3600');
  expect(status()).toBe("2 selected, pending");
  emit("GUILD_BULK_BAN_UPDATE", { guild_id: guildId });
  expect(status()).toBe("0 selected, idle");
});

test("banning several members needs both permissions", async () => {
  ready(P.BAN_MEMBERS);
  await expect(banMembers(guildId, ["50"], 0, "")).rejects.toMatchObject({ name: "AbortError" });
  expect(calls()).toEqual([]);
});

test("a raid is reported only when the server has a channel for the alert", async () => {
  await reviewRaidReport(guildId)();
  expect(calls()).toEqual([]);
  ready(P.MANAGE_GUILD | P.BAN_MEMBERS, { public_updates_channel_id: "7" });
  await reviewRaidReport(guildId)();
  expect(calls()[0].slice(0, 2)).toEqual(["POST", `/guilds/${guildId}/auto-moderation/report-raid`]);
});
