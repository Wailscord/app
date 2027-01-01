import { beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import "../index";
import { getSelectedMembers, selectMembers } from "./bulkBan";
import { changeMemberRoles, findListedMembers, kickMembers, memberListEntries, timeoutMembers } from "./bulkModeration";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: service, AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) }, proxied: (url: string) => url,
}));

const guildId = "100", experiment = murmurhash3("2026-10-guild-bulk-role-actions");
function ready(permissions: bigint, bucket = 1) {
  emit("READY", { user: ME, session_id: "s", auth_session_id_hash: "h",
    apex_experiments: { assignments: { 1: { [ME.id]: { assignments: [[experiment, 0, 8]] } } } },
    guilds: [{ id: guildId, name: "Community", owner_id: "9", features: ["COMMUNITY"], experiments: { assignments: [[experiment, bucket]] },
      members: [{ user_id: ME.id, roles: ["101"] }, { user_id: "300000000000000001", roles: [] }],
      roles: [{ id: guildId, permissions: "0", position: 0 }, { id: "101", permissions: String(permissions), position: 5 }] }] });
}
const calls = () => [...service.request.mock.calls, ...service.requestWithOptions.mock.calls];
const user = (id: string, username: string, discriminator = "0") => ({ member: { user: { id, username, discriminator } } });

beforeEach(() => {
  const body = { applied_user_ids: ["50"], unchanged_user_ids: [], failed: [{ user_id: "51" }] };
  service.request.mockReset().mockResolvedValue({ status: 200, body });
  service.requestWithOptions.mockReset().mockResolvedValue({ status: 200, body });
  ready(P.MANAGE_GUILD | P.KICK_MEMBERS | P.MODERATE_MEMBERS);
});

test("bulk actions need the server's rollout and both permissions", async () => {
  await expect(changeMemberRoles(guildId, ["50"], ["101"], "add")).rejects.toMatchObject({ name: "AbortError" });
  ready(P.KICK_MEMBERS);
  await expect(kickMembers(guildId, ["50"], "")).rejects.toMatchObject({ name: "AbortError" });
  ready(P.MANAGE_GUILD | P.MODERATE_MEMBERS, 0);
  await expect(timeoutMembers(guildId, ["50"], null)).rejects.toMatchObject({ name: "AbortError" });
  expect(calls()).toEqual([]);
});

test("kicked members leave the selection and the others stay selected", async () => {
  selectMembers(guildId, ["50", "51"]);
  await kickMembers(guildId, ["50", "51"], "Raid");
  expect(calls()[0].slice(0, 2)).toEqual(["POST", `/guilds/${guildId}/bulk/kick`]);
  expect([...getSelectedMembers(guildId)]).toEqual(["51"]);
});

test("a pasted list drops duplicates, mentions signs and empty tags", () => {
  expect(memberListEntries(" @Ada, ada\n300000000000000001  Nova#0 Otto#1234,,")).toEqual([
    { text: "Ada", username: "ada", id: undefined, tag: undefined },
    { text: "300000000000000001", username: "300000000000000001", id: "300000000000000001", tag: undefined },
    { text: "Nova#0", username: "nova", id: undefined, tag: undefined },
    { text: "Otto#1234", username: "otto", id: undefined, tag: "1234" },
  ]);
});

test("listed members are matched exactly and the rest are explained", async () => {
  service.request.mockImplementation(async (_: string, path: string) => path.endsWith("/supplemental") ? { status: 200, body: [] }
    : { status: 200, body: { members: [user("1", "ada"), user("2", "adam"), user("3", "twin", "0001"), user("4", "twin", "0002")] } });
  service.requestWithOptions.mockImplementation(service.request.getMockImplementation() ?? vi.fn());
  const found = await findListedMembers(guildId, memberListEntries("ada twin twin#0002 nobody 300000000000000001 300000000000000002"));
  expect(found).toEqual({ ids: ["1", "4", "300000000000000001"], unmatched: [
    { text: "twin", reason: "ambiguous" }, { text: "nobody", reason: "missing" }, { text: "300000000000000002", reason: "outside" }] });
});
