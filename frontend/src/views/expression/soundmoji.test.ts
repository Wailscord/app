import { afterEach, assert, expect, test, vi } from "vitest";
import { ChannelType, type SoundboardSound } from "@/discord/types";
import { DiscordService } from "@/platform/native";
import { E } from "@/platform/mock/fixtures/emoji";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit } from "@/stores/dispatcher";
import { watchPickerSounds } from "@/stores/soundboard";
import { mergeSettingsLocal } from "@/stores/userSettings";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { volumeSetting } from "@/utils/volume";
import { loadCatalog } from "@/views/audio/soundLibrary";
import { soundboardVolume, soundmojiVolume } from "@/views/audio/soundPreview";
import { toggleFavoriteSound } from "./pickerSettings";
import { suggestedSounds } from "./SoundmojiPicker";
import { canInsertSoundmoji, canUseSoundsEverywhere, getSoundmoji, searchSoundmoji, soundmojiText } from "./soundmoji";

vi.mock("@/platform/native", () => ({ DiscordService: {
  request: vi.fn(), loadFrecencySettings: vi.fn(), updateFrecencySettings: vi.fn(),
}, proxied: (s: string) => s }));

const dm = { id: "301", type: ChannelType.DM, recipient_ids: [U.ada.id] };
const sound: SoundboardSound = { guild_id: "100", sound_id: "500", name: "Hello", emoji_name: E.wave, volume: 0.6 };
const write = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES;
const external = write | Permissions.USE_EXTERNAL_SOUNDS;
const payload = { status: 200, body: { default_sounds: [{ ...sound, sound_id: 1, guild_id: undefined }], premium_sounds: [] } };

function ready(premium = 0, send = 1, mask?: string) {
  const assignments = [[murmurhash3("2026-03-soundmoji-sending"), send, 0]];
  const user = { ...ME, premium_type: premium, perks: mask == null ? undefined : { active_perks_bitmask: [mask] } };
  const guilds = ["100", "200"].map((id) => ({ id, name: id, features: [], roles: [{ id, permissions: String(external) }],
    channels: [{ id: String(Number(id) + 1), type: ChannelType.GUILD_TEXT, guild_id: id }], members: [{ user, roles: [] }] }));
  emit("READY", { user, users: [U.ada], guilds, private_channels: [dm],
    apex_experiments: { assignments: { 1: { [ME.id]: { assignments } } } } });
  const end = watchPickerSounds(["100"]);
  emit("SOUNDBOARD_SOUNDS", { guild_id: "100", soundboard_sounds: [sound] });
  return end;
}

afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("local sounds work without a subscription, not in other guilds or DMs, and edits invalidate the old tile", () => {
  const end = ready();
  const current = getSoundmoji("100", "500");
  assert(current);
  expect(current).toEqual(sound);
  expect(soundmojiText(current)).toBe("<sound:100:500>");
  expect(canInsertSoundmoji("101", current)).toBe(true);
  expect(canInsertSoundmoji("201", current)).toBe(false);
  expect(canInsertSoundmoji(dm.id, current)).toBe(false);
  emit("GUILD_SOUNDBOARD_SOUND_UPDATE", { ...sound, name: "Edited" });
  expect(canInsertSoundmoji("101", current)).toBe(false);
  expect(getSoundmoji("100", "500")?.name).toBe("Edited");
  end();
  expect(getSoundmoji("100", "500")).toBeUndefined();
});

test("Nitro, the destination permission and an unblocked recipient are independently required for external sounds", () => {
  ready(2);
  const current = getSoundmoji("100", "500");
  assert(current);
  expect(canInsertSoundmoji("201", current)).toBe(true);
  expect(canInsertSoundmoji(dm.id, current)).toBe(true);
  emit("GUILD_ROLE_UPDATE", { guild_id: "200", role: { id: "200", permissions: String(write) } });
  emit("RELATIONSHIP_ADD", { id: U.ada.id, user: U.ada, type: 2 });
  expect(canInsertSoundmoji("201", current)).toBe(false);
  expect(canInsertSoundmoji(dm.id, current)).toBe(false);
  expect(canInsertSoundmoji("101", current)).toBe(true);
  emit("GUILD_MEMBER_REMOVE", { guild_id: "100", user: ME });
  expect(canInsertSoundmoji("101", current)).toBe(false);
});

test("server-assigned perks override subscription type, never the sending experiment", () => {
  ready(2, 1, "0");
  expect(canUseSoundsEverywhere()).toBe(false);
  ready(0, 0, "16");
  expect(canUseSoundsEverywhere()).toBe(true);
  const current = getSoundmoji("100", "500");
  assert(current);
  expect(canInsertSoundmoji("101", current)).toBe(false);
});

test("numeric defaults become canonical tags but a previous session or late reply cannot supply a sound", async () => {
  ready();
  const request = vi.mocked(DiscordService.request).mockResolvedValue(payload);
  const [first, second] = await Promise.all([loadCatalog(), loadCatalog()]);
  expect(first).toBe(second);
  expect(request).toHaveBeenCalledOnce();
  const quack = first.default_sounds[0];
  expect(soundmojiText(quack)).toBe("<sound:0:1>");
  expect(canInsertSoundmoji(dm.id, quack)).toBe(true);
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  expect(canInsertSoundmoji(dm.id, quack)).toBe(false);
  const pending = loadCatalog();
  emit("LOGOUT", null);
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(getSoundmoji("0", "1")).toBeUndefined();
});

test("suggestions reserve one locked slot, skip retired sounds and fill by guild then default ID", () => {
  const group = (id: string, ids: string[]) => ({ id, title: id, sounds: ids.map((sound_id) =>
    ({ ...sound, guild_id: id, sound_id, available: sound_id !== "3" })) });
  const groups = [group("100", ["41", "20"]), group("200", ["61", "62"]), group("0", ["12", "3", "1", "2"])];
  const favorites = new Set(["61", "41", "62", "3"]);
  const history = { 12: { totalUses: 3, recentUses: [String(Date.now())] } };
  const free = suggestedSounds(groups, "100", false, favorites, history);
  expect(free.selected.map((s) => s.sound_id)).toEqual(["41", "12", "20", "1", "2", "61"]);
  expect(free.locked?.sound_id).toBe("61");
  const premium = suggestedSounds(groups, "100", true, favorites, history);
  expect(premium.selected.map((s) => s.sound_id)).toEqual(["61", "41", "62", "12", "20", "1"]);
  expect(premium.locked).toBeUndefined();
});

test("aliases, exact matches and availability sort ahead of a locked result", () => {
  const wave = { ...sound, sound_id: "501", emoji_name: null, name: "Wave" };
  const other = { ...wave, sound_id: "502", name: "Waves" };
  const groups = [{ id: "100", title: "Home", sounds: [other, sound, wave] }];
  expect(searchSoundmoji("WAVE", groups)).toEqual([wave, sound, other]);
  const locked = { ...wave, guild_id: "200", sound_id: "504" };
  expect(searchSoundmoji("wav", [...groups, { id: "200", title: "Away", sounds: [locked] }], new Set(["200"])).at(-1)).toBe(locked);
  expect(searchSoundmoji("zzzz", groups)).toEqual([]);
});

test("removing a favorite clears both arrays and appending does not reorder the rest", async () => {
  ready();
  vi.mocked(DiscordService.loadFrecencySettings).mockResolvedValue({ favoriteSoundboardSounds: {
    soundIds: ["1", "2", "3"], orderedSoundIds: ["3", "2", "1"],
  } });
  const save = vi.mocked(DiscordService.updateFrecencySettings).mockResolvedValue(undefined);
  toggleFavoriteSound("2", () => true);
  toggleFavoriteSound("4", () => true);
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(save.mock.calls.map(([, patch]) => patch)).toEqual([
    { favoriteSoundboardSounds: { soundIds: ["1", "3"], orderedSoundIds: ["3", "1"] } },
    { favoriteSoundboardSounds: { soundIds: ["1", "3", "4"], orderedSoundIds: ["3", "1"] } },
  ]);
});

test("chat volume does not override voice soundboard levels, including explicit zero", () => {
  ready();
  mergeSettingsLocal({ voiceAndVideo: { soundboardSettings: { volume: volumeSetting(70) }, soundmojiVolume: volumeSetting(40) } });
  expect(soundboardVolume()).toBeCloseTo(70);
  expect(soundmojiVolume()).toBeCloseTo(40);
  mergeSettingsLocal({ voiceAndVideo: { soundmojiVolume: 0 } });
  expect(soundmojiVolume()).toBe(0);
  expect(soundboardVolume()).toBeCloseTo(70);
});
