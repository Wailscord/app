import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import type { Guild, SoundboardSound } from "@/discord/types";
import { mockTransport, request } from "@/platform/mock";
import { on } from "@/platform/mock/emitter";
import { E } from "@/platform/mock/fixtures/emoji";
import { ME, U } from "@/platform/mock/fixtures/users";
import { media } from "@/platform/mock/media";
import type { GatewayDispatch } from "@/platform/types";
import { soundboardURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { dispatch, emit } from "../dispatcher";
import { getGuildSounds, watchPickerSounds } from "../soundboard";
import { createGuild } from "./guilds";
import { createGuildSound, deleteGuildSound, editGuildSound, getSoundboardAccess, requestGuildSounds } from "./guildSoundboard";

vi.mock("@/platform/native", () => ({
  DiscordService: {
    request: (...args: Parameters<typeof request>) => request(...args),
    gatewaySend: (...args: unknown[]) => mockTransport.call("DiscordService", "GatewaySend", args),
  },
  proxied: (url: string) => media(new URL(url)),
}));

let guild: Guild;
let id: string;
let disconnect: () => void;
const data = "data:audio/ogg;base64,T2dnUw==";
const fields = { name: "Doorbell", volume: 0.6, emoji_name: E.wave };
const changed = { name: "Knock", volume: 0, emoji_id: "123456789012345678" };

beforeEach(async () => {
  emit("READY", { user: ME, guilds: [] });
  guild = await createGuild("Radio");
  id = guild.id;
  disconnect = on("discord:dispatch", (event) => dispatch(event as GatewayDispatch));
});

afterEach(() => {
  disconnect();
  request("DELETE", `/guilds/${id}`, null, null);
  emit("LOGOUT", null);
});

function grant(permissions: bigint) {
  emit("GUILD_UPDATE", { id, owner_id: U.kai.id, roles: [{ ...guild.roles[0], permissions: String(permissions) }] });
}

function otherSound(sound_id: string): SoundboardSound {
  return { ...fields, sound_id, guild_id: id, user_id: U.nova.id };
}

test("creator uploads survive a new list, clear emoji and disappear from previews after deletion", async () => {
  grant(Permissions.CREATE_GUILD_EXPRESSIONS);
  expect(getSoundboardAccess(id)?.canUpload).toBe(false);
  await requestGuildSounds(id);
  expect(getGuildSounds(id)).toEqual([]);
  await createGuildSound(id, fields, data);
  const created = getGuildSounds(id)?.[0];
  assert(created);
  expect(getGuildSounds(id)).toMatchObject([{ ...fields, user_id: ME.id }]);
  expect(soundboardURL(created.sound_id)).toBe(data);
  await editGuildSound(id, created.sound_id, changed);
  await requestGuildSounds(id);
  expect(getGuildSounds(id)).toMatchObject([{ ...changed, emoji_name: null }]);
  await editGuildSound(id, created.sound_id, { name: "Drums", volume: 1 });
  expect(getGuildSounds(id)).toMatchObject([{ name: "Drums", emoji_name: null, emoji_id: null }]);
  await deleteGuildSound(id, created.sound_id);
  expect(soundboardURL(created.sound_id)).not.toBe(data);
  await requestGuildSounds(id);
  expect(getGuildSounds(id)).toEqual([]);
});

test("only managers can edit other people's sounds and open dialogs recheck permissions", async () => {
  await requestGuildSounds(id);
  await createGuildSound(id, fields, data);
  const created = getGuildSounds(id)?.[0];
  assert(created);
  emit("GUILD_SOUNDBOARD_SOUND_CREATE", otherSound("101"));
  grant(Permissions.CREATE_GUILD_EXPRESSIONS);
  await expect(editGuildSound(id, "101", changed)).rejects.toThrow(/permission/i);
  await expect(deleteGuildSound(id, "101")).rejects.toThrow(/permission/i);
  grant(Permissions.MANAGE_GUILD_EXPRESSIONS);
  expect(getSoundboardAccess(id)?.canEdit(otherSound("101"))).toBe(true);
  await expect(createGuildSound(id, fields, data)).rejects.toThrow(/permission/i);
  grant(Permissions.USE_SOUNDBOARD | Permissions.MANAGE_GUILD);
  await expect(requestGuildSounds(id)).rejects.toThrow(/permission/i);
  await expect(editGuildSound(id, created.sound_id, changed)).rejects.toThrow(/permission/i);
  await expect(deleteGuildSound(id, created.sound_id)).rejects.toThrow(/permission/i);
  expect(getGuildSounds(id)).toBeUndefined();
});

test("a call picker can read sounds without gaining management rights or keeping them after it closes", async () => {
  grant(Permissions.USE_SOUNDBOARD);
  emit("GUILD_MEMBER_UPDATE", { guild_id: id, user: ME, roles: [], pending: false });
  const list = () => emit("SOUNDBOARD_SOUNDS", { guild_id: id, soundboard_sounds: [
    otherSound("101"), otherSound("../files"), { ...otherSound("103"), guild_id: "999" },
  ] });
  const close = watchPickerSounds([id]);
  list();
  expect(getGuildSounds(id)).toEqual([otherSound("101")]);
  expect(getSoundboardAccess(id)).toBeNull();
  await expect(deleteGuildSound(id, "101")).rejects.toThrow(/permission/i);
  const closeDraft = watchPickerSounds([id]);
  close();
  close();
  expect(getGuildSounds(id)).toEqual([otherSound("101")]);
  closeDraft();
  list();
  expect(getGuildSounds(id)).toBeUndefined();
  const closeAgain = watchPickerSounds([id]);
  list();
  emit("GUILD_MEMBER_REMOVE", { guild_id: id, user: ME });
  list();
  expect(getGuildSounds(id)).toBeUndefined();
  closeAgain();
});

test("losing a grant discards sounds and a delayed list cannot restore them", async () => {
  grant(Permissions.MANAGE_GUILD_EXPRESSIONS);
  const list = { guild_id: id, soundboard_sounds: [otherSound("103")] };
  emit("SOUNDBOARD_SOUNDS", list);
  expect(getSoundboardAccess(id)?.sounds).toEqual(list.soundboard_sounds);
  emit("GUILD_ROLE_DELETE", { guild_id: id, role_id: id });
  await expect(requestGuildSounds(id)).rejects.toThrow(/permission/i);
  emit("SOUNDBOARD_SOUNDS", list);
  const role = { ...guild.roles[0], id: "manager", permissions: String(Permissions.MANAGE_GUILD_EXPRESSIONS) };
  emit("GUILD_ROLE_CREATE", { guild_id: id, role });
  const member = { guild_id: id, user: ME };
  emit("GUILD_MEMBER_UPDATE", { ...member, roles: [role.id] });
  expect(getSoundboardAccess(id)).toMatchObject({ sounds: undefined, canUpload: false });
  emit("SOUNDBOARD_SOUNDS", list);
  expect(getSoundboardAccess(id)?.sounds).toEqual(list.soundboard_sounds);
  emit("GUILD_MEMBER_UPDATE", { ...member, roles: [] });
  emit("GUILD_MEMBER_UPDATE", { ...member, roles: [role.id] });
  expect(getGuildSounds(id)).toBeUndefined();
  emit("GUILD_UPDATE", { id, geo_restricted: true });
  emit("SOUNDBOARD_SOUNDS", list);
  expect(getSoundboardAccess(id)).toBeNull();
  expect(getGuildSounds(id)).toBeUndefined();
});

test("server capacity follows extra slots and ignores other guilds' sounds", async () => {
  const sounds = Array.from({ length: 8 }, (_, i) => otherSound(String(i + 100)));
  emit("GUILD_SOUNDBOARD_SOUNDS_UPDATE", { guild_id: id, soundboard_sounds: [...sounds, { ...otherSound("999"), guild_id: "200" }] });
  expect(getGuildSounds(id)).toEqual(sounds);
  await expect(createGuildSound(id, fields, data)).rejects.toThrow(/permission/i);
  emit("GUILD_UPDATE", { id, premium_features: { additional_sound_slots: 10 } });
  expect(getSoundboardAccess(id)).toMatchObject({ capacity: 18, canUpload: true });
  emit("GUILD_UPDATE", { id, features: ["MORE_SOUNDBOARD"] });
  expect(getSoundboardAccess(id)?.capacity).toBe(200);
  emit("GUILD_UPDATE", { id, premium_features: { additional_sound_slots: 220 } });
  expect(getSoundboardAccess(id)?.capacity).toBe(228);
  emit("GUILD_DELETE", { id, unavailable: true });
  emit("SOUNDBOARD_SOUNDS", { guild_id: id, soundboard_sounds: sounds });
  expect(getGuildSounds(id)).toBeUndefined();
  await expect(requestGuildSounds(id)).rejects.toThrow(/permission/i);
});

test("a delayed edit cannot roll back a newer gateway change or cross a login", async () => {
  await requestGuildSounds(id);
  await createGuildSound(id, fields, data);
  const sound = getGuildSounds(id)?.[0];
  assert(sound);
  const pending = editGuildSound(id, sound.sound_id, changed);
  emit("GUILD_SOUNDBOARD_SOUND_UPDATE", { ...sound, name: "Live" });
  await pending;
  expect(getGuildSounds(id)).toMatchObject([{ name: "Live" }]);
  const late = editGuildSound(id, sound.sound_id, fields);
  emit("READY", { user: U.nova, guilds: [] });
  await expect(late).rejects.toMatchObject({ name: "AbortError" });
  expect(getGuildSounds(id)).toBeUndefined();
});

test("invalid volume, names, emoji combinations and rejected audio leave the server empty", async () => {
  await requestGuildSounds(id);
  for (const patch of [{ name: "A" }, { name: "a".repeat(33) }, { volume: 1.01 }, { volume: -1 }, { volume: NaN }, { emoji_id: "123" }]) {
    await expect(createGuildSound(id, { ...fields, ...patch }, data)).rejects.toThrow();
  }
  await expect(createGuildSound(id, fields, "data:audio/ogg;base64,-----")).rejects.toThrow(/invalid soundboard/i);
  await requestGuildSounds(id);
  expect(getGuildSounds(id)).toEqual([]);
});
