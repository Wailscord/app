import { beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { GUILDS } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { media } from "@/platform/mock/media";
import { memberAvatarURL, memberBannerURL, userAvatarURL, userBannerURL } from "@/utils/cdn";
import { emit } from "../dispatcher";
import { deleteRecentAvatar, loadRecentAvatars, useRecentAvatars } from "../recentAvatars";
import { saveProfile } from "./account";
import { fetchUserProfile } from "./misc";

vi.mock("@/platform/native", () => ({ DiscordService: { request: (...args: Parameters<typeof request>) => request(...args) }, proxied: (url: string) => media(new URL(url)) }));

beforeEach(() => {
  const { guild, member } = membership();
  emit("READY", { user: ME, session_id: "gateway", auth_session_id_hash: "account",
    guilds: [{ id: guild.id, joined_at: guild.joinedAt, members: [member] }] });
  return () => emit("LOGOUT", null);
});

const avatar = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const banner = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";

function membership() {
  for (const guild of GUILDS) {
    const member = guild.members.find((m) => m.user_id === ME.id);
    if (member) return { guild, member };
  }
  throw new Error("Missing mock membership");
}

test("server and personal images resolve independently, including after clearing overrides", async () => {
  const { guild, member } = membership();
  const before = { avatar: member.avatar, banner: member.banner };
  const original = { avatar: ME.avatar, banner: ME.banner };
  try {
    await saveProfile(ME.id, undefined, { avatar, banner });
    await saveProfile(ME.id, guild.id, { avatar: banner, banner: avatar });
    expect(userAvatarURL(ME, false, 64)).toBe(avatar);
    expect(userBannerURL(ME.id, ME.banner, true)).toBe(banner);
    expect(memberAvatarURL(guild.id, ME.id, member.avatar, true, 128)).toBe(banner);
    expect(memberBannerURL(guild.id, ME.id, member.banner)).toBe(avatar);
    const profile = await fetchUserProfile(ME.id, { guildId: guild.id });
    expect(profile.user_profile?.banner).toMatch(/^a_[\da-f]+$/);
    expect(profile.guild_member_profile?.banner).toMatch(/^[\da-f]+$/);
    await saveProfile(ME.id, guild.id, { avatar: null, banner: null });
    expect(await fetchUserProfile(ME.id, { guildId: guild.id })).toMatchObject({
      guild_member: { avatar: null }, guild_member_profile: { banner: null }, user_profile: { banner: profile.user_profile?.banner },
    });
    expect(userAvatarURL(ME)).toBe(avatar);
    await saveProfile(ME.id, undefined, { banner: null });
    expect((await fetchUserProfile(ME.id)).user_profile?.banner).toBeNull();
    expect(userAvatarURL(ME)).toBe(avatar);
  } finally {
    await saveProfile(ME.id, undefined, { avatar: null, banner: null });
    await saveProfile(ME.id, guild.id, { avatar: null, banner: null });
    Object.assign(ME, original);
    Object.assign(member, before);
  }
});

test("archive restore sends an id instead of re-uploading a stale preview in each profile scope", async () => {
  const { guild, member } = membership();
  const saved = ME.avatar, savedMember = member.avatar, before = member.banner;
  try {
    await saveProfile(ME.id, undefined, { avatar, avatarOrigin: { description: "Clouds" } });
    await loadRecentAvatars();
    const archived = useRecentAvatars.getState().avatars[0];
    expect(archived.description).toBe("Clouds");
    await saveProfile(ME.id, undefined, { avatar: null });
    const restore = { avatar: "preview", avatarOrigin: { archived } };
    await saveProfile(ME.id, undefined, restore);
    expect(userAvatarURL(ME)).toBe(avatar);
    await saveProfile(ME.id, guild.id, restore);
    expect(memberAvatarURL(guild.id, ME.id, member.avatar, false, 128)).toBe(avatar);
    await loadRecentAvatars();
    expect(await deleteRecentAvatar(archived)).toBe(true);
    await expect(saveProfile(ME.id, guild.id, { ...restore, banner })).rejects.toThrow(/getting your file/);
    expect(member.banner).toBe(before);
    expect(userAvatarURL(ME)).toBe(avatar);
  } finally {
    await saveProfile(ME.id, undefined, { avatar: null });
    await saveProfile(ME.id, guild.id, { avatar: null });
    ME.avatar = saved;
    member.avatar = savedMember;
  }
});

test("without Nitro a rejected image patch does not change the existing avatar or display name", async () => {
  const before = { avatar: ME.avatar, premium_type: ME.premium_type, global_name: ME.global_name };
  const { guild } = membership();
  try {
    ME.premium_type = 3;
    await saveProfile(ME.id, undefined, { avatar });
    await expect(saveProfile(ME.id, undefined, { avatar: null, banner: avatar, name: "Rejected" })).rejects.toThrow(/Nitro/);
    await expect(saveProfile(ME.id, guild.id, { avatar })).rejects.toThrow(/Nitro/);
    await expect(saveProfile(ME.id, undefined, { avatar: banner })).rejects.toThrow(/Nitro/);
    await expect(saveProfile(ME.id, undefined, { avatar: "data:image/svg+xml,<svg/>" })).rejects.toThrow(/Invalid avatar/);
    expect(userAvatarURL(ME)).toBe(avatar);
    expect(ME.global_name).toBe(before.global_name);
  } finally {
    await saveProfile(ME.id, undefined, { avatar: null });
    Object.assign(ME, before);
  }
});
