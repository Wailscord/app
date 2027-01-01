import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { on } from "@/platform/mock/emitter";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { mockConnections } from "@/platform/mock/rest/connections";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as state from "@/platform/mock/state";
import type { GatewayDispatch } from "@/platform/types";
import { dispatch, emit, getMember } from "@/stores";
import {
  changeLinkedRole, checkEligibility, fetchLinkedRoles, fetchRoleAppConnection, meetsRequirements, requirementText,
  roleApplications, roleSession, type Eligibility,
} from "./linkedRoleRequirements";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service }));

const pass = { connection_type: "github", result: true };
const fail = { connection_type: "spotify", result: false };

test("one complete group qualifies, a partial or empty group does not", () => {
  expect(meetsRequirements([[fail, pass], [pass]])).toBe(true);
  expect(meetsRequirements([[fail, pass], [fail], []])).toBe(false);
  expect(meetsRequirements([])).toBe(false);
});

test("strict thresholds show the first and last eligible values", () => {
  const text = (rule: object, tone?: "demand") => renderToStaticMarkup(requirementText({ connection_type: "steam", ...rule }, tone));
  const age = { connection_metadata_field: "created_at", operator: 4, value: "29" };
  expect(text(age)).toBe("At least 30 days old account");
  expect(text(age, "demand")).toBe("Must have at least 30 days old account");
  expect(text({ ...age, connection_type: "ebay", connection_metadata_field: "unique_negative_feedback_count", operator: 3, value: "2" })).toBe("At most 1 Negative Feedback Review");
  expect(text({ connection_type: "paypal", connection_metadata_field: "verified", operator: 1, value: "1" }, "demand")).toBe("Must have a verified bank account");
  expect(text({ connection_type: "application", description: "Rank", operator: 3, value: "11" })).toContain("<strong>10</strong>");
  expect(text({ ...age, connection_metadata_field: "unknown" })).toBe("");
});

const pixelId = "1393381343232001000";
const appRule = { connection_type: "application", application_id: pixelId, result: true };
const application = { id: pixelId, name: "Pixel Foundry" };

function pixelApp(groups: Eligibility) {
  const app = roleApplications(groups).get(pixelId);
  if (!app) throw new Error("Missing Pixel Foundry challenge");
  return app;
}

test("a second failed check for the same app blocks its preview, even if a different group qualifies", () => {
  const groups = [[appRule, pass], [{ ...appRule, result: false }]];
  expect(meetsRequirements(groups)).toBe(true);
  expect(roleApplications(groups).get(pixelId)?.passed).toBe(false);
});

test("only an application challenge with a matching HTTPS verification URL can offer the browser handoff", () => {
  const url = "https://gallery.example/verify?mode=account";
  function link(role_connections_verification_url: string, id = pixelId, connection_type = "application") {
    const rule = { ...appRule, result: false, connection_type, application: { ...application, id, role_connections_verification_url } };
    return roleApplications([[rule]]).get(pixelId)?.verificationURL?.href;
  }
  expect(link(url)).toBe(url);
  expect(link(url, "987")).toBeUndefined();
  expect(link(url, pixelId, "application_identity")).toBeUndefined();
  for (const unsafe of ["javascript:alert(1)", "http://gallery.example/", "https://name@evil.example/", "https://evil.example/\u202Eexample"]) {
    expect(link(unsafe)).toBeUndefined();
  }
});

describe("linked roles", () => {
  const { id, role, members } = G.lounge;
  const member = members.find((m) => m.user_id === ME.id);
  if (!member) throw new Error("Missing lounge member");
  const initial = member.roles;
  beforeEach(() => {
    vi.spyOn(state, "mockState").mockReturnValue(state.createState());
    service.request.mockReset().mockImplementation(request);
    emit("READY", structuredClone(buildSnapshot(state.mockState())));
    return on("discord:dispatch", (event) => dispatch(event as GatewayDispatch));
  });
  afterEach(() => {
    member.roles = initial;
    emit("LOGOUT", {});
    vi.restoreAllMocks();
  });

  test("eligibility and the member update agree after getting and leaving a role", async () => {
    const session = roleSession();
    const providers = await fetchLinkedRoles(id);
    expect(providers.get(role.Supporter)?.map(({ name }) => name)).toEqual(["Spotify", "Twitch"]);
    expect(meetsRequirements(await checkEligibility(id, role.Supporter))).toBe(true);
    await changeLinkedRole(session, id, role.Supporter, "assign");
    expect(getMember(id, ME.id)?.roles).toContain(role.Supporter);
    await changeLinkedRole(session, id, role.Supporter, "unassign");
    expect(getMember(id, ME.id)?.roles).toEqual(initial);
  });

  test("a verified application can be previewed without granting a role that still needs other accounts", async () => {
    expect((await fetchLinkedRoles(id)).get(role.Artists)?.map(({ name }) => name)).toContain("Pixel Foundry");
    const groups = await checkEligibility(id, role.Artists);
    expect(meetsRequirements(groups)).toBe(false);
    expect(groups.flat()).not.toContainEqual(expect.objectContaining({ metadata: expect.anything() }));
    const app = pixelApp(groups);
    const preview = await fetchRoleAppConnection(roleSession(), id, role.Artists, app);
    expect(preview).toMatchObject({
      application: { id: pixelId, name: "Pixel Foundry" }, platform_username: ME.username,
      metadata: { builder: "1" }, application_metadata: { builder: { type: 7, name: "Featured builder" } },
    });
    expect(member.roles).toEqual(initial);
    await expect(changeLinkedRole(roleSession(), id, role.Artists, "assign")).rejects.toMatchObject({ status: 403 });
    expect(member.roles).not.toContain(role.Artists);
  });

  test("revoking the role grant removes the private connection and fails the application check", async () => {
    const app = pixelApp(await checkEligibility(id, role.Artists));
    const grant = mockConnections(state.mockState()).grants.find((row) => row.application.id === pixelId);
    if (!grant) throw new Error("Missing Pixel Foundry grant");
    request("DELETE", `/oauth2/tokens/${grant.id}`, null, null);
    expect(await fetchRoleAppConnection(roleSession(), id, role.Artists, app)).toBeUndefined();
    const denied = pixelApp(await checkEligibility(id, role.Artists));
    expect(denied.passed).toBe(false);
    service.request.mockClear();
    expect(await fetchRoleAppConnection(roleSession(), id, role.Artists, denied)).toBeUndefined();
    expect(service.request).not.toHaveBeenCalled();
  });

  test("a mismatched app in eligibility cannot enable a grant or preview", async () => {
    service.request.mockResolvedValueOnce({ status: 200, body: [[{ ...appRule, application: { ...application, id: "987" } }]] });
    await expect(checkEligibility(id, role.Artists)).rejects.toThrow(/incomplete/);
  });

  test("the preview never substitutes another app, a revoked connection or another user's metadata", async () => {
    const app = pixelApp([[appRule]]);
    service.request.mockResolvedValueOnce({ status: 200, body: [
      null, { application: { ...application, id: "987" } }, { application, user_id: "987" },
      { application, revoked: true }, { application, platform_name: {} },
    ] });
    expect(await fetchRoleAppConnection(roleSession(), id, role.Artists, app)).toBeUndefined();
  });

  test.each(["logout", "reauth", "leave", "delete", "acquire"])("drops a pending private preview on %s", async (event) => {
    const app = pixelApp([[appRule]]);
    const preview = fetchRoleAppConnection(roleSession(), id, role.Artists, app);
    if (event === "logout") emit("LOGOUT", {});
    if (event === "reauth") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "new" });
    if (event === "leave") emit("GUILD_MEMBER_REMOVE", { guild_id: id, user: ME });
    if (event === "delete") emit("GUILD_ROLE_DELETE", { guild_id: id, role_id: role.Artists });
    if (event === "acquire") emit("GUILD_MEMBER_UPDATE", { guild_id: id, user: ME, roles: [...initial, role.Artists] });
    await expect(preview).rejects.toThrow(/session changed|no longer available/i);
  });

  test("a previous session, a deleted role and a departed member cannot grant a role", async () => {
    const session = roleSession();
    emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "new" });
    await expect(changeLinkedRole(session, id, role.Supporter, "assign")).rejects.toThrow(/session changed/);
    emit("GUILD_ROLE_DELETE", { guild_id: id, role_id: role.Supporter });
    await expect(changeLinkedRole(roleSession(), id, role.Supporter, "assign")).rejects.toThrow(/no longer available/);
    emit("GUILD_MEMBER_REMOVE", { guild_id: id, user: ME });
    await expect(changeLinkedRole(roleSession(), id, role.Contributors, "unassign")).rejects.toThrow(/no longer available/);
    expect(member.roles).toEqual(initial);
  });
});
