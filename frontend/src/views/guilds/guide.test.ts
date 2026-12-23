import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { mockState } from "@/platform/mock/state";
import { emit, getChannel } from "@/stores";
import { canViewCommunity, isGuideNewcomer } from "@/stores/guildPages";
import { Permissions } from "@/utils/permissions";
import { fetchGuide, guideChannel, guideGuild, guideSections } from "./guide";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: {}, proxied: (url: string) => url }));

const { id, ch } = G.lounge;

beforeEach(() => {
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(mockState()));
});
afterEach(() => { emit("LOGOUT", {}); });

test("the welcome checklist ends at seven days or early completion, but published resources remain", () => {
  const joined = { user_id: ME.id, roles: [], joined_at: "2026-03-01T00:00:00Z" };
  const week = Date.parse("2026-03-08T00:00:00Z");
  expect(isGuideNewcomer(joined, week - 1)).toBe(true);
  expect(isGuideNewcomer(joined, week)).toBe(false);
  expect(isGuideNewcomer({ ...joined, flags: 64 }, week - 1)).toBe(false);
  emit("GUILD_MEMBER_UPDATE", { ...joined, guild_id: id, flags: 64 });
  expect(canViewCommunity(id, "@home")).toBe(true);
  for (const target of [ch.rules, ch.announcements]) emit("CHANNEL_UPDATE", { ...getChannel(target), flags: 0 });
  expect(canViewCommunity(id, "@home")).toBe(false);
  expect(canViewCommunity(id, "channel-browser")).toBe(true);
  emit("GUILD_MEMBER_UPDATE", { ...joined, guild_id: id, pending: true });
  expect(canViewCommunity(id, "channel-browser")).toBe(false);
});
test("a resource link selects its channel only while the member can see it", async () => {
  const guide = await fetchGuide(id, ME.id);
  assert.isNotNull(guide);
  const selected = guideSections(guide, ch.rules).sections.flatMap((s) => s.rows.filter((row) => row.selected));
  expect(selected.map((row) => row.channel.id)).toEqual([ch.rules]);
  const deny = [{ id, type: 0, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }];
  emit("CHANNEL_UPDATE", { ...getChannel(ch.rules), permission_overwrites: deny });
  expect(guideChannel(id, ch.rules)).toBeUndefined();
  const updated = guideSections(guide, ch.rules);
  expect(updated.found).toBe(false);
  expect(updated.sections.flatMap((s) => s.rows.map((row) => row.channel.id))).not.toContain(ch.rules);
});

test("a guide cannot expose private, deleted, category or other server targets", () => {
  const result = guideSections({
    guild_id: id, enabled: true,
    new_member_actions: [ch.staff, "0", ch.cat_info, G.cafe.ch.general].map((channel_id) => ({ channel_id, title: "Hidden" })),
  }, ch.staff);
  expect(result).toEqual({ found: false, sections: [] });
});

test("stale accounts and non-community servers cannot request or open the guide", async () => {
  expect(await fetchGuide(id, "0")).toBeNull();
  expect(await fetchGuide(G.homelab.id, ME.id)).toBeNull();
  expect(service.request).not.toHaveBeenCalled();
  emit("LOGOUT", {});
  expect(guideGuild(id, ME.id)).toBeUndefined();
});

test("disabled or missing guides show an empty state while access errors propagate", async () => {
  expect(await fetchGuide(G.cafe.id, ME.id)).toBeNull();
  service.request.mockResolvedValueOnce({ status: 404, body: { message: "Not found" } });
  expect(await fetchGuide(id, ME.id)).toBeNull();
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Missing access" } });
  await expect(fetchGuide(id, ME.id)).rejects.toMatchObject({ status: 403 });
});
