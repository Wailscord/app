import { beforeEach, expect, test, vi } from "vitest";
import { mockTransport, request } from "@/platform/mock";
import { GUILDS } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import * as state from "@/platform/mock/state";
import { profileColorHex, profileThemeColors } from "@/utils/profileColors";
import { emit } from "../dispatcher";
import { useLurkingStore } from "../lurking";
import { getMember } from "../member";
import { getCurrentUser, useUserStore } from "../user";
import { maskContact, resendVerificationEmail, saveProfile } from "./account";
import { fetchUserProfile } from "./misc";

const { native, resend, mfa, openModal } = vi.hoisted(() => ({
  native: { request: vi.fn(), requestWithOptions: vi.fn() }, resend: vi.fn(), mfa: vi.fn(), openModal: vi.fn(),
}));
vi.mock("@/platform/native", () => ({
  DiscordService: { ...native, resendVerificationEmail: resend },
  proxied: (url: string) => url,
}));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: mfa }));
vi.mock("@/views/menus/shared", () => ({ openModal }));

const guild = GUILDS.find((guild) => guild.members.some((member) => member.user_id === ME.id));
const member = guild?.members.find((member) => member.user_id === ME.id);
if (!guild || !member) throw new Error("Missing mock membership");
const guildId = guild.id;

beforeEach(() => {
  const original = { ...ME };
  const server = { theme_colors: member.theme_colors, nick: member.nick, display_name_styles: member.display_name_styles };
  native.request.mockReset().mockImplementation(request);
  native.requestWithOptions.mockReset().mockImplementation(request);
  mfa.mockReset();
  openModal.mockReset();
  emit("READY", { user: ME, session_id: "gateway", auth_session_id_hash: "account",
    guilds: [{ id: guildId, joined_at: guild.joinedAt, members: [member] }] });
  return () => {
    Object.assign(ME, original);
    Object.assign(member, server);
    emit("LOGOUT", null);
  };
});

test("account details conceal the full email local part and all but the last four phone digits", () => {
  expect(maskContact("email", "long.address+test@example.invalid")).toBe("*****************@example.invalid");
  expect(maskContact("phone", "+12025550141")).toBe("********0141");
  expect(maskContact("phone", "123")).toBe("***");
  expect(maskContact("email", "missing-domain")).toBe("**************");
});

test("resending requires an unverified email on the active account and never marks it verified", async () => {
  const verified = ME.verified;
  const snapshot = vi.spyOn(state, "mockState").mockReturnValue(state.createState());
  resend.mockReset().mockImplementation((id) => mockTransport.call("DiscordService", "ResendVerificationEmail", [id]));
  try {
    await expect(resendVerificationEmail(ME.id)).rejects.toMatchObject({ name: "AbortError" });
    ME.verified = false;
    useUserStore.setState({ users: new Map([[ME.id, { ...ME }]]) });
    await expect(resendVerificationEmail("2")).rejects.toMatchObject({ name: "AbortError" });
    expect(resend).not.toHaveBeenCalled();
    await expect(mockTransport.call("DiscordService", "ResendVerificationEmail", ["2"])).resolves.toMatchObject({ status: 403 });
    await resendVerificationEmail(ME.id);
    expect(resend.mock.calls).toEqual([[ME.id]]);
    expect(getCurrentUser()?.verified).toBe(false);
    await expect(resendVerificationEmail(ME.id)).rejects.toMatchObject({ status: 429 });
    resend.mockResolvedValueOnce({ status: 204 });
    const sending = resendVerificationEmail(ME.id);
    useUserStore.setState({ currentUserId: "2" });
    await expect(sending).rejects.toMatchObject({ name: "AbortError" });
  } finally {
    ME.verified = verified;
    snapshot.mockRestore();
  }
});

test.each(["login", "gateway"])("a late receipt cannot confirm an email after a %s change with the same account", async (change) => {
  useUserStore.setState({ users: new Map([[ME.id, { ...ME, verified: false }]]), authSession: { hash: "same" } });
  resend.mockResolvedValueOnce({ status: 204 });
  const sending = resendVerificationEmail(ME.id);
  if (change === "gateway") useLurkingStore.setState((state) => ({ generation: state.generation + 1 }));
  else useUserStore.setState({ authSession: { hash: "same" } });
  await expect(sending).rejects.toMatchObject({ name: "AbortError" });
});

test("clearing a server override preserves the main pronouns and unrelated fields", async () => {
  const before = await fetchUserProfile(ME.id, { guildId });
  try {
    await saveProfile(ME.id, guildId, { pronouns: "he/they" });
    await saveProfile(ME.id, undefined, { pronouns: "she/they" });
    expect(await fetchUserProfile(ME.id, { guildId })).toMatchObject({
      guild_member_profile: { pronouns: "he/they" }, user_profile: { pronouns: "she/they" },
    });
    await saveProfile(ME.id, guildId, { pronouns: "" });
    expect(await fetchUserProfile(ME.id, { guildId })).toMatchObject({
      guild_member_profile: { pronouns: null }, user_profile: { pronouns: "she/they", bio: before.user_profile?.bio },
    });
    await saveProfile(ME.id, undefined, { pronouns: "" });
    expect((await fetchUserProfile(ME.id)).user_profile?.pronouns).toBe("");
  } finally {
    await saveProfile(ME.id, guildId, { pronouns: String(before.guild_member_profile?.pronouns ?? "") });
    await saveProfile(ME.id, undefined, { pronouns: String(before.user_profile?.pronouns ?? "") });
  }
});

test("black is a valid banner color and clearing it does not restore the previous color", async () => {
  ME.premium_type = 0;
  await saveProfile(ME.id, undefined, { accentColor: 0 });
  expect(profileColorHex(getCurrentUser()?.accent_color)).toBe("#000000");
  expect((await fetchUserProfile(ME.id, { guildId })).user_profile?.accent_color).toBe(0);
  await saveProfile(ME.id, undefined, { accentColor: null });
  expect((await fetchUserProfile(ME.id)).user_profile?.accent_color).toBeNull();
});

test("server themes override the main theme until reset, without modifying the main banner color", async () => {
  const banner = ME.accent_color;
  await saveProfile(ME.id, guildId, { themeColors: [0, 0xffffff] });
  await saveProfile(ME.id, undefined, { themeColors: [0x010203, 0] });
  const result = await fetchUserProfile(ME.id, { guildId });
  expect(profileThemeColors(result.guild_member_profile?.theme_colors)).toEqual([0, 0xffffff]);
  expect(profileThemeColors(result.user_profile?.theme_colors)).toEqual([0x010203, 0]);
  await saveProfile(ME.id, guildId, { themeColors: null });
  expect(await fetchUserProfile(ME.id, { guildId })).toMatchObject({
    guild_member_profile: { theme_colors: null }, user_profile: { theme_colors: [0x010203, 0], accent_color: banner },
  });
  await saveProfile(ME.id, undefined, { themeColors: null });
  expect((await fetchUserProfile(ME.id)).user_profile?.theme_colors).toBeNull();
});

test("a rejected theme leaves the rest of the profile intact", async () => {
  const before = await fetchUserProfile(ME.id, { guildId });
  ME.premium_type = 3;
  await expect(saveProfile(ME.id, guildId, { themeColors: [1, 2], bio: "Rejected" })).rejects.toThrow(/Nitro/);
  await expect(saveProfile(ME.id, undefined, { themeColors: [1, 2], name: "Rejected" })).rejects.toThrow(/Nitro/);
  expect((await fetchUserProfile(ME.id, { guildId })).guild_member_profile).toEqual(before.guild_member_profile);
  expect(ME.global_name).toBe(before.user.global_name);
});

test("invalid color data cannot override the main profile", async () => {
  for (const value of [[null, null], [null, 1], [1, 2, 3], [0xffffff + 1, 1], [1, -1], [0.5, 1], ["1", 2]]) {
    expect(profileThemeColors(value)).toBeNull();
  }
  const before = ME.accent_color;
  await expect(saveProfile(ME.id, guildId, { accentColor: 123 })).rejects.toThrow(/banner color/);
  await expect(saveProfile(ME.id, undefined, { accentColor: -1 })).rejects.toThrow(/banner color/);
  expect(ME.accent_color).toBe(before);
});

test("a failed avatar upload preserves the accepted profile update", async () => {
  await expect(saveProfile(ME.id, undefined, { avatar: "bad", accentColor: 0xabcdef })).rejects.toThrow(/Invalid avatar/);
  expect(getCurrentUser()?.accent_color).toBe(0xabcdef);
  expect((await fetchUserProfile(ME.id)).user_profile?.accent_color).toBe(0xabcdef);
});

test("switching users mid-save never applies the remaining changes to the new account", async () => {
  const name = ME.global_name;
  const saving = saveProfile(ME.id, undefined, { accentColor: 42, name: "Unsent" });
  useUserStore.setState({ currentUserId: "another-user" });
  await expect(saving).rejects.toMatchObject({ name: "AbortError" });
  expect(ME.global_name).toBe(name);
  expect(getCurrentUser()).toBeUndefined();
});

const solid = { font_id: 3, effect_id: 1, colors: [] };
const gradient = { font_id: 8, effect_id: 2, colors: [0, 0xffffff] };
const wire = { display_name_font_id: 8, display_name_effect_id: 2, display_name_colors: [0, 0xffffff] };
const reset = { display_name_font_id: null, display_name_effect_id: null, display_name_colors: null };
const memberPath = `/guilds/${guildId}/members/@me`;

test("name styles travel only with identity and round-trip independently from profile fields and other scopes", async () => {
  const style = { ...gradient, colors: [...gradient.colors], premium_type: 0 };
  const saving = saveProfile(ME.id, undefined, { name: "Wren", accentColor: 0, displayNameStyles: style });
  style.colors[0] = -1;
  await saving;
  await saveProfile(ME.id, guildId, { name: "Server Wren", displayNameStyles: solid });
  await saveProfile(ME.id, undefined, { name: "New Wren" });
  expect(native.request.mock.calls).toEqual([
    ["PATCH", "/users/@me/profile", null, { accent_color: 0 }],
    ["PATCH", "/users/@me", null, { global_name: "Wren", ...wire }],
    ["PATCH", memberPath, null, { nick: "Server Wren", display_name_font_id: 3, display_name_effect_id: 1, display_name_colors: [] }],
    ["PATCH", "/users/@me", null, { global_name: "New Wren" }],
  ]);
  expect(getCurrentUser()).toMatchObject({ display_name_styles: gradient, accent_color: 0, global_name: "New Wren", premium_type: 2 });
  expect(getMember(guildId, ME.id)).toMatchObject({ display_name_styles: solid, nick: "Server Wren", roles: member.roles });
  expect(await fetchUserProfile(ME.id, { guildId })).toMatchObject({
    user: { display_name_styles: gradient }, guild_member: { display_name_styles: solid, user: { display_name_styles: gradient } },
  });
  expect(ME).not.toHaveProperty("display_name_colors");
  expect(member).not.toHaveProperty("display_name_font_id");

  ME.premium_type = 0;
  emit("USER_UPDATE", { id: ME.id, premium_type: 0 });
  await saveProfile(ME.id, guildId, { displayNameStyles: null });
  expect(native.request).toHaveBeenLastCalledWith("PATCH", memberPath, null, reset);
  expect(getMember(guildId, ME.id)?.display_name_styles).toBeNull();
  expect(member.display_name_styles).toBeNull();
  expect(ME.display_name_styles).toEqual(gradient);
  await saveProfile(ME.id, undefined, { displayNameStyles: null });
  expect(native.request).toHaveBeenLastCalledWith("PATCH", "/users/@me", null, reset);
  expect(getCurrentUser()).toMatchObject({ display_name_styles: null, global_name: "New Wren", accent_color: 0, premium_type: 0 });
  expect(ME.display_name_styles).toBeNull();
});

test("campaign fonts, invalid palettes and unknown effects reject the entire draft before any write", async () => {
  for (const displayNameStyles of [
    { ...solid, font_id: 17 }, { ...solid, effect_id: 1001 }, { ...gradient, colors: [] }, { ...solid, colors: [-1] },
  ]) {
    await expect(saveProfile(ME.id, undefined, { displayNameStyles, bio: "Not sent", name: "Not sent" })).rejects.toThrow();
  }
  expect(native.request).not.toHaveBeenCalled();
});

test.each([undefined, 0, 1, 3])("premium type %s cannot use a style even if the fetched profile has Nitro", async (premium_type) => {
  emit("USER_UPDATE", { id: ME.id, premium_type });
  for (const scope of [undefined, guildId]) {
    await expect(saveProfile(ME.id, scope, { displayNameStyles: gradient, bio: "Not sent", name: "Not sent" })).rejects.toThrow(/Nitro/);
  }
  expect(native.request).not.toHaveBeenCalled();
});

test("offline identity rejects forged, partial, off-scope and unentitled styles without applying other fields", () => {
  const other = guild.members.find((m) => m.user_id !== ME.id);
  if (!other) throw new Error("Missing second member");
  const previous = { name: ME.global_name, nick: member.nick, other: other.display_name_styles };
  for (const body of [
    { display_name_styles: gradient }, { display_name_font_id: 8 }, { ...reset, display_name_colors: [] },
    { ...wire, display_name_font_id: 17 }, { ...wire, display_name_colors: [0] }, { ...wire, premium_type: 2 },
  ]) {
    expect(request("PATCH", "/users/@me", null, { global_name: "Not saved", ...body }).status).toBe(400);
    expect(request("PATCH", memberPath, null, { nick: "Not saved", ...body }).status).toBe(400);
  }
  for (const path of ["/users/@me/profile", `/guilds/${guildId}/profile/@me`, `${memberPath}/nick`]) {
    expect(request("PATCH", path, null, wire).status).toBe(400);
  }
  expect(request("PATCH", `/guilds/${guildId}/members/${other.user_id}`, null, wire).status).toBe(403);
  expect(request("PATCH", memberPath, null, { ...wire, roles: [] }).status).toBe(400);
  ME.premium_type = 1;
  expect(request("PATCH", "/users/@me", null, { ...wire, global_name: "Not saved" }).status).toBe(403);
  expect(request("PATCH", memberPath, null, { ...wire, nick: "Not saved" }).status).toBe(403);
  expect({ name: ME.global_name, nick: member.nick, other: other.display_name_styles }).toEqual(previous);
});

test.each(["close", "login", "gateway", "downgrade", "leave"])("%s during the profile write blocks its late result and the identity write", async (change) => {
  const before = getMember(guildId, ME.id);
  native.request.mockResolvedValueOnce({ status: 200, body: { guild_id: guildId, bio: "Late" } });
  let mounted = true;
  const pending = saveProfile(ME.id, guildId, { displayNameStyles: solid, bio: "Late" }, () => mounted);
  if (change === "close") mounted = false;
  if (change === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  if (change === "gateway") useLurkingStore.setState((s) => ({ generation: s.generation + 1 }));
  if (change === "downgrade") emit("USER_UPDATE", { id: ME.id, premium_type: 1 });
  if (change === "leave") emit("GUILD_MEMBER_REMOVE", { guild_id: guildId, user: ME });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).toHaveBeenCalledOnce();
  expect(getMember(guildId, ME.id)).toBe(change === "leave" ? undefined : before);
});

test("a late style reply cannot undo another client's choice or apply a pending server tag", async () => {
  native.request.mockResolvedValueOnce({ status: 200, body: { id: ME.id, display_name_styles: solid } });
  const pending = saveProfile(ME.id, undefined, { displayNameStyles: solid, primaryGuildId: null });
  emit("USER_UPDATE", { id: ME.id, display_name_styles: gradient });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).toHaveBeenCalledOnce();
  expect(getCurrentUser()?.display_name_styles).toEqual(gradient);
});

test("identity replies must match the requested account, server and style, and cannot restore unrelated stale fields", async () => {
  const before = getMember(guildId, ME.id);
  for (const extra of [{ user_id: "2" }, { user: { id: "2" } }, { guild_id: "2" }, { display_name_styles: gradient }]) {
    native.request.mockResolvedValueOnce({ status: 200, body: { user_id: ME.id, display_name_styles: solid, ...extra } });
    await expect(saveProfile(ME.id, guildId, { displayNameStyles: solid })).rejects.toThrow();
    expect(getMember(guildId, ME.id)).toBe(before);
  }
  native.request.mockResolvedValueOnce({ status: 200, body: { id: "2", display_name_styles: solid } });
  await expect(saveProfile(ME.id, undefined, { displayNameStyles: solid })).rejects.toThrow();
  native.request.mockResolvedValueOnce({ status: 200, body: { id: ME.id, display_name_styles: solid, bio: "Old" } });
  const pending = saveProfile(ME.id, undefined, { displayNameStyles: solid });
  emit("USER_UPDATE", { id: ME.id, bio: "New" });
  await pending;
  expect(getCurrentUser()).toMatchObject({ bio: "New", display_name_styles: solid });
});

test("profile request failures do not expose echoed private data", async () => {
  native.request.mockResolvedValueOnce({ status: 400, body: { code: 50035, message: "private bio", errors: { bio: "private bio" } } });
  await expect(saveProfile(ME.id, undefined, { displayNameStyles: gradient })).rejects.toMatchObject({
    message: "HTTP 400", body: { code: 50035 },
  });
  native.request.mockRejectedValueOnce(new Error("private bio"));
  await expect(saveProfile(ME.id, undefined, { bio: "private bio" })).rejects.not.toThrow(/private bio/);
});

test("an MFA retry loses write authority when Nitro expires", async () => {
  native.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "offline", methods: [{ type: "totp" }] } } });
  mfa.mockImplementationOnce((_challenge, verify) => {
    emit("USER_UPDATE", { id: ME.id, premium_type: 0 });
    return verify({ ticket: "offline", mfa_type: "totp", data: "fixture" });
  });
  await expect(saveProfile(ME.id, undefined, { displayNameStyles: solid })).rejects.toMatchObject({ name: "AbortError" });
  expect(mfa).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).not.toHaveBeenCalled();
});

test("a captcha solution submitted after the editor closes cannot replay the write", async () => {
  native.request.mockResolvedValueOnce({ status: 400, body: { captcha_key: ["required"], captcha_service: "offline" } });
  let mounted = true;
  const close = vi.fn();
  openModal.mockImplementationOnce((render) => {
    const captcha = render().props.children.props;
    queueMicrotask(() => { mounted = false; captcha.onSolved({ key: "fixture" }); });
    return close;
  });
  await expect(saveProfile(ME.id, undefined, { displayNameStyles: solid }, () => mounted)).rejects.toMatchObject({ name: "AbortError" });
  expect(close).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).not.toHaveBeenCalled();
});
