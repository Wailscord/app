import { afterEach, expect, test } from "vitest";
import { ChannelType } from "@/discord/types";
import { setLocale } from "@/i18n";
import { DEFAULT_EVERYONE, Permissions } from "@/utils/permissions";
import { guildPresets } from "./guildPresets";

afterEach(() => setLocale("en-US"));

test("starters use general for system messages even when welcome-and-rules comes first", () => {
  const [blank, ...starters] = guildPresets();
  expect(blank).toMatchObject({ code: "2TffvPucqHkN", channels: [], system_channel_id: null });
  expect(starters.map((preset) => preset.id)).toEqual(["GAMING", "FRIENDS", "STUDY", "SCHOOL_CLUB", "LOCAL_COMMUNITY", "CREATORS"]);
  for (const preset of starters) {
    const system = preset.channels.find((channel) => channel.id === preset.system_channel_id);
    expect(system).toMatchObject({ type: ChannelType.GUILD_TEXT, name: "general" });
    const categories = new Set(preset.channels.filter((channel) => channel.type === ChannelType.GUILD_CATEGORY).map((channel) => channel.id));
    for (const channel of preset.channels) {
      if (channel.type !== ChannelType.GUILD_CATEGORY) expect(categories).toContain(channel.parent_id);
    }
  }
});

test("school club preserves both meeting rooms and sends decimal permission strings without administrator", () => {
  const presets = guildPresets();
  const club = presets.find((preset) => preset.id === "SCHOOL_CLUB");
  expect(club?.channels.filter((channel) => channel.id === "22").map((channel) => channel.name)).toEqual(["Meeting Room 1", "Meeting Room 2"]);
  const [everyone, officers] = club?.roles ?? [];
  expect(everyone.permissions).toBe(DEFAULT_EVERYONE.toString());
  expect(officers.permissions).toMatch(/^\d+$/);
  const permissions = BigInt(officers.permissions);
  expect(permissions & DEFAULT_EVERYONE).toBe(DEFAULT_EVERYONE);
  expect(permissions & Permissions.MANAGE_ROLES).toBe(Permissions.MANAGE_ROLES);
  expect(permissions & (Permissions.ADMINISTRATOR | Permissions.MANAGE_GUILD)).toBe(0n);
  expect(presets.filter((preset) => preset.id !== "SCHOOL_CLUB").some((preset) => preset.roles)).toBe(false);
});

test("study rooms follow the active locale and retain their distinct numbers", async () => {
  await setLocale("de");
  const study = guildPresets().find((preset) => preset.id === "STUDY");
  expect(study?.label).toBe("Lerngruppe");
  expect(study?.channels.slice(-2).map((channel) => channel.name)).toEqual(["Lernraum 1", "Lernraum 2"]);
});
