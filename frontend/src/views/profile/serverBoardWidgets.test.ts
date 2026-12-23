import { afterEach, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { canUseProjects } from "@/stores/projectAccess";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { installedWidgets, publishedWidget } from "./serverBoardWidgets";

vi.mock("@/platform/native", () => ({ DiscordService: {}, proxied: (s: string) => s }));
const serverFlag = murmurhash3("2026-07-vibegrations-guild");
const actor = { id: "9", username: "Tester", discriminator: "0", avatar: null };
const widget = { id: "42", application_id: "43", guild_id: "50", install_scope: "guild", supported_surfaces: [1, 3], owner_user_id: "7" };
function ready(bucket: number) {
  emit("READY", { user: actor, session_id: "connected", auth_session_id_hash: "initial",
    apex_experiments: { assignments: { 1: { [actor.id]: { assignments: [[serverFlag, 0, 8]] } } } },
    guilds: [{ id: "50", owner_id: "7", name: "Guild", joined_at: "2024-01-01", features: [], experiments: { assignments: [[serverFlag, bucket]] },
      roles: [{ id: "50", position: 0, permissions: String(Permissions.VIEW_CHANNEL) }],
      members: [{ user_id: actor.id, roles: [] }], channels: [] }] });
}

afterEach(() => {
  emit("LOGOUT", null);
  useStreamerMode.setState(useStreamerMode.getInitialState(), true);
});

test("bucket two offers installed widgets without granting the creator rollout", () => {
  ready(0);
  const removed = new Set<string>();
  expect(installedWidgets([widget], removed).size).toBe(0);
  ready(2);
  expect(canUseProjects()).toBe(false);
  expect([...installedWidgets([widget, widget, { ...widget, application_id: "44", install_scope: "user" },
    { ...widget, application_id: "45", supported_surfaces: [7], preview_supported_surfaces: [3] },
    { ...widget, application_id: "46", guild_id: "99", preview_guild_id: "50" },
    { ...widget, application_id: null, preview_application_id: "47" }], removed).keys()]).toEqual(["43"]);
  expect(installedWidgets([widget, { ...widget, id: "51" }, widget], removed).size).toBe(0);
  expect(installedWidgets([widget], new Set(["42"])).size).toBe(0);
  useRolePreviewStore.setState({ byGuild: new Map([["50", { userId: actor.id, roleIds: [] }]]) });
  expect(installedWidgets([widget], removed).size).toBe(0);
});

test("resolve all three layouts from the first matching published version only", () => {
  const surfaces = { widget_top: { components: {} }, widget_bottom: { components: {} }, add_widget_preview: {} };
  const published = { application_id: "43", status: "published", surfaces };
  const draft = { ...published, status: "draft" };
  const wrong = { ...published, application_id: "44" };
  expect(publishedWidget("43", [draft, wrong, published])).toBe(published);
  expect(publishedWidget("43", [wrong, draft])).toBeUndefined();
  for (const key of Object.keys(surfaces)) {
    const incomplete = { ...published, surfaces: { ...surfaces, [key]: null } };
    expect(publishedWidget("43", [draft, incomplete, published])).toBeUndefined();
  }
});
