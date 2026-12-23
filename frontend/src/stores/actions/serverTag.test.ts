import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { tagPacks, validServerTag } from "@/discord/serverTag";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME, U } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { Permissions } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { serverTagEditor } from "./serverTag";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
const id = G.homelab.id;
const original = { tag: "CORE", badge: 6, badge_color_primary: null, badge_color_secondary: null };
const wire = { ...original, id, visibility: 1, badge_hash: "leaf", description: "Unrelated" };
const edited = { ...original, tag: "猫2", badge: 0, badge_color_primary: "#112233", badge_color_secondary: "#00ff00" };
const enabled = ["GUILD_TAGS"];
const open = () => serverTagEditor(id, () => true);

function grant(permissions: bigint) {
  emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { id, permissions: String(permissions | Permissions.VIEW_CHANNEL) } });
}

beforeEach(() => {
  emit("READY", buildSnapshot(createState()));
  emit("GUILD_UPDATE", { id, owner_id: U.nova.id, features: enabled, profile: { tag: "CORE", badge: "leaf" } });
  emit("GUILD_MEMBER_UPDATE", { guild_id: id, user: { id: ME.id }, roles: [] });
  grant(Permissions.MANAGE_GUILD);
  service.request.mockReset();
});
afterEach(() => emit("LOGOUT", {}));

test("Manage Server can change a tag without sending unrelated profile fields, then disable it", async () => {
  const editor = open();
  service.request.mockResolvedValueOnce({ status: 200, body: wire });
  const loaded = await editor.load();
  expect(loaded).toEqual({ value: original, visible: true });
  service.request.mockResolvedValueOnce({ status: 200, body: { ...wire, ...edited, badge_hash: "sword" } });
  const saved = await editor.save(loaded.value, edited);
  expect(service.request).toHaveBeenLastCalledWith("PATCH", `/guilds/${id}/profile`, null, edited);
  expect(saved).toEqual(edited);
  expect(getGuild(id)?.profile).toEqual({ tag: edited.tag, badge: "sword" });
  service.request.mockResolvedValueOnce({ status: 200, body: { ...wire, ...edited, tag: null, badge_hash: null } });
  await editor.save(saved, { ...saved, tag: null });
  expect(getGuild(id)?.profile).toBeNull();
});

test("the base perk and each badge pack are independent and cannot be inferred from other boosts", async () => {
  const editor = open();
  for (const { feature, badges } of tagPacks) {
    for (const badge of badges) {
      const draft = { ...original, badge };
      expect(validServerTag(draft, [feature], original)).toBe(false);
      expect(validServerTag(draft, [...enabled, feature], original)).toBe(true);
      await expect(editor.save(original, draft)).rejects.toThrow();
    }
  }
  for (const tag of ["", "ABCDE", "a b", "@!", "\n"]) expect(validServerTag({ ...original, tag }, enabled, original)).toBe(false);
  for (const badge of [-1, 0.1, 10, 20, 41]) expect(validServerTag({ ...original, badge }, enabled, original)).toBe(false);
  expect(validServerTag({ ...edited, badge_color_primary: "#abc" }, enabled, original)).toBe(false);
  expect(validServerTag({ ...edited, badge: 10 }, enabled, { ...original, badge: 10 })).toBe(true);
  emit("GUILD_UPDATE", { id, features: [] });
  await expect(editor.save(original, edited)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("dismissed editors, role loss and a changed tag block writes before dispatch", async () => {
  const editor = open();
  await expect(serverTagEditor(id, () => false).save(original, edited)).rejects.toThrow();
  grant(Permissions.MANAGE_ROLES);
  await expect(editor.save(original, edited)).rejects.toThrow();
  grant(Permissions.MANAGE_GUILD);
  emit("GUILD_UPDATE", { id, profile: { tag: "NEW", badge: "heart" } });
  await expect(editor.save(original, edited)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("an earlier HTTP response does not restore an externally replaced tag", async () => {
  const editor = open();
  service.request.mockResolvedValueOnce({ status: 200, body: { ...wire, ...edited } });
  const saving = editor.save(original, edited);
  emit("GUILD_UPDATE", { id, profile: { tag: "NEW", badge: "heart" } });
  await expect(saving).rejects.toThrow();
  expect(getGuild(id)?.profile?.tag).toBe("NEW");
});

test("rate limits and wrong-guild responses leave the confirmed tag intact", async () => {
  const editor = open();
  service.request.mockResolvedValueOnce({ status: 429, body: {} });
  await expect(editor.save(original, edited)).rejects.toMatchObject({ status: 429 });
  service.request.mockResolvedValueOnce({ status: 200, body: { ...wire, ...edited, id: G.cafe.id } });
  await expect(editor.save(original, edited)).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: { ...wire, badge: "invalid" } });
  await expect(editor.load()).rejects.toThrow();
  expect(getGuild(id)?.profile?.tag).toBe("CORE");
});

test("a new gateway session or permission loss invalidates a loaded editor", async () => {
  const editor = open();
  service.request.mockResolvedValueOnce({ status: 200, body: wire });
  const reading = editor.load();
  grant(Permissions.VIEW_AUDIT_LOG);
  await expect(reading).rejects.toThrow();
  grant(Permissions.MANAGE_GUILD);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...wire, ...edited } });
  const saving = editor.save(original, edited);
  emit("READY", buildSnapshot(createState()));
  await expect(saving).rejects.toThrow();
  expect(getGuild(id)?.profile?.tag).not.toBe(edited.tag);
});
