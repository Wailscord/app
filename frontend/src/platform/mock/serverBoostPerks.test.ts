import { afterEach, beforeEach, expect, test } from "vitest";
import { Permissions } from "@/utils/permissions";
import { G } from "./fixtures/guilds";
import { ME, U } from "./fixtures/users";
import { request } from "./index";
import { media } from "./media";
import { applyMockBoostPerks } from "./rest/serverBoostPerks";
import { createState, mockState } from "./state";

const guild = G.homelab;
const path = `/guilds/${guild.id}/vanity-url`;
const gif = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
const original = guild.properties;
const everyone = guild.roles.find((role) => role.id === guild.id);
const self = guild.members.find((member) => member.user_id === ME.id);
if (!everyone || !self) throw new Error("Missing member or default role");
const { roles } = self, { permissions } = everyone;

beforeEach(() => {
  Object.assign(mockState(), createState());
  guild.properties = { ...original, owner_id: U.nova.id, premium_tier: 3, features: ["BANNER", "INVITE_SPLASH", "VANITY_URL"] };
  everyone.permissions = String(Permissions.VIEW_CHANNEL | Permissions.MANAGE_GUILD);
  self.roles = [];
});
afterEach(() => {
  guild.properties = original;
  self.roles = roles;
  everyone.permissions = permissions;
});

test("media validation is atomic and only animated banners need the extra grant", () => {
  const fields = { splash: gif, banner: gif };
  expect(applyMockBoostPerks(guild, fields)?.status).toBe(403);
  expect(fields.splash).toBe(gif);
  guild.properties.features.push("ANIMATED_BANNER");
  expect(applyMockBoostPerks(guild, { banner: gif, splash: "hash" })?.status).toBe(400);
  expect(applyMockBoostPerks(guild, { banner: gif.replace("gif", "png") })?.status).toBe(400);
  expect(applyMockBoostPerks(guild, { premium_progress_bar_enabled: 1 })?.status).toBe(400);
  expect(applyMockBoostPerks(guild, fields)).toBeUndefined();
  expect(fields.banner).toMatch(/^a_[\w-]+$/);
  expect(fields.splash).not.toBe(gif);
  expect(media(new URL(`https://cdn.discordapp.com/banners/${guild.id}/${fields.banner}.webp`))).toBe(gif);
  Object.assign(guild.properties, fields);
  expect(applyMockBoostPerks(guild, { banner: null, splash: null })).toBeUndefined();
  everyone.permissions = String(Permissions.VIEW_CHANNEL | Permissions.VIEW_AUDIT_LOG);
  expect(applyMockBoostPerks(guild, { premium_progress_bar_enabled: true })?.status).toBe(403);
});

test("offline invite reads and edits require administrator, and tier alone never grants edits", () => {
  expect(request("GET", path, null, null).status).toBe(403);
  expect(request("PATCH", path, null, { code: "private" }).status).toBe(403);
  everyone.permissions = String(Permissions.ADMINISTRATOR);
  for (const code of ["a".repeat(26), "a b", "a/b", G.lounge.properties.vanity_url_code]) {
    expect(request("PATCH", path, null, { code }).status).toBe(400);
  }
  const channels = guild.channels;
  try {
    guild.channels = [];
    expect(request("PATCH", path, null, { code: "home-lab" }).body).toMatchObject({ code: 10003 });
  } finally { guild.channels = channels; }
  expect(request("PATCH", path, null, { code: "Home-Lab" }).body).toMatchObject({ code: "home-lab" });
  expect(request("GET", path, null, null).body).toMatchObject({ code: "home-lab" });
  guild.properties.features.push("GUILD_WEB_PAGE_VANITY_URL");
  expect(request("PATCH", path, null, { code: "" }).body).toMatchObject({ code: 20040 });
  guild.properties.features = ["GUILD_WEB_PAGE_VANITY_URL"];
  expect(request("GET", path, null, null).body).toMatchObject({ code: "home-lab" });
  expect(request("PATCH", path, null, { code: "new" }).status).toBe(403);
  guild.properties.features = ["VANITY_URL"];
  expect(request("PATCH", path, null, { code: "" }).body).toMatchObject({ code: null });
});
