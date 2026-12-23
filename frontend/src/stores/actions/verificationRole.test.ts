import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions as P } from "@/utils/permissions";
import { emit, getGuild, getRole } from "../index";
import { reviewVerificationRole } from "./verificationRole";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

const id = "100", actor = "1", route = `/guilds/${id}`, gate = `${route}/config-gates`;
const experiment = murmurhash3("2026-04_guild_verification_role");
function role(roleId: string) {
  const value = getRole(id, roleId);
  assert(value);
  return value;
}
const open = () => reviewVerificationRole(id, () => true);
const abort = { name: "AbortError" };
const result = (body: unknown) => ({ status: 200, body });
const configured = () => getGuild(id)?.verification_role_id;
const patches = () => service.request.mock.calls.filter(([method]) => method === "PATCH");
let enabled: boolean;
function ready(bucket = 0, permissions = P.MANAGE_GUILD, auth = "a") {
  emit("READY", { user: { id: actor, username: "me" }, session_id: "verification", auth_session_id_hash: auth,
    apex_experiments: { assignments: { 1: { [actor]: { assignments: [[experiment, 0, 8]] } } } },
    guilds: [{ id, name: "Server", owner_id: "2", channels: [], verification_role_id: "101", experiments: { assignments: [[experiment, bucket]] },
      roles: [{ id, position: 0, managed: false, permissions: "0" },
        { id: "101", name: "Members", position: 3, managed: false, permissions: "0" },
        { id: "102", name: "Verified", position: 2, managed: true, tags: { guild_connections: null }, permissions: "0" },
        { id: "103", name: "Moderators", position: 1, managed: false, permissions: String(permissions) },
        { id: "104", name: "Bot", position: 4, managed: true, tags: { bot_id: "42" }, permissions: "0" }],
      members: [{ user_id: actor, roles: ["103"] }],
    }],
  });
}

beforeEach(() => {
  enabled = true;
  service.request.mockReset().mockImplementation((method, url, _query, body) => {
    if (method === "GET" && url === gate) return result({ guild_verification_role_enabled: enabled });
    if (method === "PATCH" && url === route) return result({ ...body, id, name: "Unrelated stale data" });
    throw new Error("Unexpected request");
  });
  ready();
});
afterEach(() => emit("LOGOUT", null));

test("Manage Server without Manage Roles can require a linked role above the actor, without applying unrelated guild fields", async () => {
  const review = await open();
  expect(review.canSet).toBe(true);
  await review.save("101", role("102"));
  expect(patches()).toEqual([["PATCH", route, null, { verification_role_id: "102" }]]);
  expect(getGuild(id)).toMatchObject({ name: "Server", verification_role_id: "102" });
});

test("a guild experiment permits setup without the config gate, but never everyone, bot roles or a different role snapshot", async () => {
  ready(1);
  const review = await open();
  for (const candidate of [role(id), role("104"), { ...role("102") }, role("101")]) {
    await expect(review.save("101", candidate)).rejects.toMatchObject(abort);
  }
  expect(service.request).not.toHaveBeenCalled();
  await review.save("101", role("103"));
  expect(configured()).toBe("103");
});

test("a withdrawn rollout permits clearing a retired or missing role, never replacing it", async () => {
  const review = await open();
  enabled = false;
  await expect(review.save("101", role("102"))).rejects.toMatchObject(abort);
  const retired = await open();
  expect(retired.canSet).toBe(false);
  emit("GUILD_ROLE_DELETE", { guild_id: id, role_id: "101" });
  await expect(retired.save("101", role("103"))).rejects.toMatchObject(abort);
  await retired.save("101", null);
  expect(patches()).toEqual([["PATCH", route, null, { verification_role_id: null }]]);
  expect(configured()).toBeNull();
});

test("a dismissed session, a lost permission and a new sign-in prevent writes", async () => {
  ready(0, P.MANAGE_ROLES);
  await expect(open()).rejects.toMatchObject(abort);
  expect(service.request).not.toHaveBeenCalled();
  ready();
  let mounted = true;
  const review = await reviewVerificationRole(id, () => mounted);
  mounted = false;
  await expect(review.save("101", null)).rejects.toMatchObject(abort);
  const authorized = await open();
  emit("GUILD_MEMBER_UPDATE", { guild_id: id, user_id: actor, roles: [] });
  await expect(authorized.save("101", null)).rejects.toMatchObject(abort);
  ready(0, P.MANAGE_GUILD, "b");
  await expect(authorized.save("101", null)).rejects.toMatchObject(abort);
  expect(patches()).toEqual([]);
});

test("a concurrent edit or deleted selection during gate refresh prevents dispatch", async () => {
  const review = await open();
  service.request.mockImplementationOnce(() => {
    emit("GUILD_ROLE_DELETE", { guild_id: id, role_id: "102" });
    return result({ guild_verification_role_enabled: true });
  });
  await expect(review.save("101", role("102"))).rejects.toMatchObject(abort);
  emit("GUILD_UPDATE", { id, verification_role_id: "103" });
  await expect(review.save("101", null)).rejects.toMatchObject(abort);
  expect(patches()).toEqual([]);
});

test("only a matching acknowledgement may apply; gateway changes and a replacement session win the race", async () => {
  const review = await open();
  for (const body of [{ id: "999", verification_role_id: null }, { id }, { id, verification_role_id: "103" }]) {
    service.request.mockResolvedValueOnce(result(body));
    await expect(review.save("101", null)).rejects.toThrow();
    expect(configured()).toBe("101");
  }
  service.request.mockImplementationOnce(() => {
    emit("GUILD_UPDATE", { id, verification_role_id: "102" });
    return result({ id, verification_role_id: null });
  });
  await expect(review.save("101", null)).rejects.toMatchObject(abort);
  expect(configured()).toBe("102");
  service.request.mockImplementationOnce(() => {
    emit("GUILD_UPDATE", { id, verification_role_id: null });
    return result({ id, verification_role_id: null });
  });
  await review.save("102", null);
  expect(configured()).toBeNull();
  ready();
  const previous = await open();
  service.request.mockImplementationOnce(() => { ready(0, P.MANAGE_GUILD, "new"); return result({ id, verification_role_id: null }); });
  await expect(previous.save("101", null)).rejects.toMatchObject(abort);
  expect(configured()).toBe("101");
});
