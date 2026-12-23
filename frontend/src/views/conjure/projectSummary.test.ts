import { afterEach, expect, test, vi } from "vitest";
import { canCreateProject, canUseProjects } from "@/stores/projectAccess";
import { emit } from "@/stores/dispatcher";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { byRecent, canPinApp, projectSummary } from "./projectSummary";

vi.mock("@/platform/native", () => ({ DiscordService: {}, proxied: (s: string) => s }));
const manage = Permissions.MANAGE_GUILD | Permissions.MANAGE_CHANNELS;
const serverFlag = murmurhash3("2026-07-vibegrations-guild"), userFlag = murmurhash3("2026-07-vibegrations-user");
const actor = { id: "9", username: "Tester", discriminator: "0", avatar: null };
const personal = { id: "84", name: "Garden", owner_user_id: actor.id, install_scope: "user", supported_surfaces: [8] };
const shared = { ...personal, install_scope: "guild", owner_user_id: "8", flags: 1, has_full_access: true, guild_id: "50" };
const entries = new Map<string, number>();
function ready(bucket = 1, user = 0, permissions = manage) {
  emit("READY", { user: actor, session_id: "current", auth_session_id_hash: "first",
    apex_experiments: { assignments: { 1: { [actor.id]: { assignments: [[serverFlag, 0, 8], [userFlag, user]] } } } },
    guilds: [{ id: "50", owner_id: "7", name: "Guild", joined_at: "2024-01-01", features: [], experiments: { assignments: [[serverFlag, bucket]] },
      roles: [{ id: "50", position: 0, permissions: String(permissions | Permissions.VIEW_CHANNEL) }],
      members: [{ user_id: actor.id, roles: [] }], channels: [] }] });
}

afterEach(() => {
  emit("LOGOUT", null);
  useStreamerMode.setState(useStreamerMode.getInitialState(), true);
});

test("bucket two needs a user assignment and both grants to create on that server", () => {
  ready(0, 1);
  expect(canUseProjects()).toBe(false);
  ready(2);
  expect(canUseProjects("50")).toBe(false);
  for (const grant of [Permissions.MANAGE_CHANNELS, Permissions.MANAGE_GUILD]) {
    ready(2, 1, grant);
    expect(canUseProjects()).toBe(true);
    expect(canCreateProject("50")).toBe(false);
  }
  ready(2, 1);
  expect(canCreateProject("50")).toBe(true);
  useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
  expect(canUseProjects()).toBe(false);
  useStreamerMode.setState({ enabled: false });
  useRolePreviewStore.setState({ byGuild: new Map([["50", { userId: actor.id, roleIds: [] }]]) });
  expect(canUseProjects()).toBe(false);
});

test("only the exact workspace and grant can expose a shared project, never a private editor payload", () => {
  ready();
  const row = { ...shared, editor: { files: [{ name: "secret" }] }, ticket: "secret", history: ["secret"], private_url: "secret" };
  const allowed = projectSummary(row, actor.id, entries, "50");
  expect(allowed).toMatchObject({ name: "Garden", owned: false, participating: false, unread: false });
  expect(JSON.stringify(allowed)).not.toContain("secret");
  expect(projectSummary(row, actor.id, entries)).toBeUndefined();
  const participating = new Map([[row.id, 2]]);
  expect(projectSummary(row, actor.id, participating)).toMatchObject({ participating: true, unread: true });
  for (const overrides of [{ flags: 2 }, { flags: "1" }, { has_full_access: false }, { id: "84?ticket=other" },
    { owner_user_id: undefined }, { guild_id: "77", preview_guild_id: "50" }, { guild_id: null, preview_guild_id: "50" }]) {
    expect(projectSummary({ ...row, ...overrides }, actor.id, participating, "50")).toBeUndefined();
  }
  emit("GUILD_DELETE", { id: "50" });
  expect(projectSummary(row, actor.id, participating, "50")).toBeUndefined();
  expect(canUseProjects()).toBe(false);
});

test("pins require a supported owned personal app and recent dates outrank snowflake order", () => {
  ready();
  function own(changes = {}) {
    const p = projectSummary({ ...personal, ...changes }, actor.id, entries);
    if (!p) throw Error("Missing owned project");
    return p;
  }
  expect(canPinApp(own())).toBe(true);
  expect(canPinApp(own({ supported_surfaces: [3], preview_supported_surfaces: [2] }))).toBe(true);
  expect(canPinApp(own({ supported_surfaces: [7] }))).toBe(false);
  expect(canPinApp(own({ flags: 8 }))).toBe(false);
  expect(canPinApp(own({ install_scope: "guild", guild_id: "50" }))).toBe(false);
  const sorted = [own(), own({ id: "81", updated_at: "2026-12-01T10:00:00Z" }), own({ id: "90" })].sort(byRecent);
  expect(sorted.map(p => p.id)).toEqual(["81", "90", "84"]);
});
