import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { useFamilyCenter } from "@/stores/familyCenter";
import { useUserStore } from "@/stores/user";
import { setting, useUserSettingsStore } from "@/stores/userSettings";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { updateUserSettings } from "@/stores/actions/misc";
import { FamilyManagedNotice } from "../familyCenter/FamilyManagedNotice";
import { SensitiveMediaControls, SensitiveMediaVerificationRequired, setSensitiveMedia } from "./SensitiveMedia";
import { refreshAgeVerificationAccount } from "@/stores/actions/ageGroup";
import { sensitiveMediaDisabled, sensitiveMediaNeedsVerification, sensitiveMediaOptions, sensitiveMediaValues, type SensitiveMediaPolicy } from "./sensitiveMediaPolicy";

const native = vi.hoisted(() => ({ save: vi.fn(), request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: { updateUserSettings: native.save, request: native.request }, isMock: false, proxied: (url: string) => url }));
vi.mock("@/extensions/registry", () => ({ showToast: vi.fn() }));
const adult: SensitiveMediaPolicy = { nsfwAllowed: true, teenDefaults: 0, ageGates: 0, managed: false };
const currentUser = { id: "media-account", username: "media-account", discriminator: "0", avatar: null, global_name: null, nsfw_allowed: true };
const guardian = { user_id: "guardian", requestor_id: "media-account", link_type: 1, link_status: 2, created_at: "", updated_at: "" };
function accept(patch: Record<string, unknown>) {
  const settings = { ...useUserSettingsStore.getState().settings };
  for (const [section, fields] of Object.entries(patch)) settings[section] = { ...(settings[section] as object), ...(fields as object) };
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: settings });
  return { settings };
}
function render(kind: "explicit" | "gore" = "explicit") {
  for (const store of [useUserStore, useUserSettingsStore, useFamilyCenter, useDataRestrictions]) Object.assign(store.getInitialState(), store.getState());
  return renderToStaticMarkup(<><FamilyManagedNotice /><SensitiveMediaControls kind={kind} /></>);
}
beforeEach(() => {
  emit("LOGOUT", null);
  emit("READY", { user: currentUser, guilds: [], user_settings: {}, linked_users: [] });
  native.save.mockImplementation(async (_id: string, patch: Record<string, unknown>) => accept(patch));
});
afterEach(() => { emit("LOGOUT", null); native.save.mockReset(); native.request.mockReset(); });

test.each([
  [0, true, { friends: 1, others: 1, servers: 1 }],
  [1, true, { friends: 1, others: 3, servers: 1 }],
  [2, true, { friends: 3, others: 3, servers: 1 }],
  [0, false, { friends: 2, others: 2, servers: 2 }],
  [1, false, { friends: 2, others: 3, servers: 2 }],
  [2, false, { friends: 3, others: 3, servers: 2 }],
] as const)("explicit legacy filter %s with nsfwAllowed %s retains native scope defaults", (legacy, nsfwAllowed, expected) => {
  expect(sensitiveMediaValues("explicit", undefined, legacy, { ...adult, nsfwAllowed })).toEqual(expected);
});

test("unset enums use per-scope legacy defaults without overwriting explicit own choices", () => {
  expect(sensitiveMediaValues("explicit", { explicitContentFriendDm: "BLUR", explicitContentNonFriendDm: 0, explicitContentGuilds: "SHOW" }, 2, { ...adult, teenDefaults: 1 })).toEqual({ friends: 2, others: 3, servers: 1 });
  expect(sensitiveMediaValues("explicit", undefined, undefined, { ...adult, nsfwAllowed: null })).toEqual({ friends: 1, others: 3, servers: 1 });
  expect(sensitiveMediaValues("gore", { goreContentFriendDm: "UNSET_EXPLICIT_CONTENT_REDACTION", goreContentNonFriendDm: "SHOW" }, 2, adult)).toEqual({ friends: 1, others: 1, servers: 1 });
});

test("graphic media does not inherit the legacy sexual media filter", () => {
  expect(sensitiveMediaValues("gore", undefined, 2, adult)).toEqual({ friends: 1, others: 3, servers: 1 });
  expect(sensitiveMediaValues("gore", undefined, 0, { ...adult, nsfwAllowed: false })).toEqual({ friends: 2, others: 3, servers: 2 });
});

test.each([undefined, 1, 2, 5, 99999])("regional sensitive defaults require adult verification, status %s", (ageVerificationStatus) => {
  const policy = { ...adult, teenDefaults: 1, ageGates: 2, ageVerificationStatus };
  expect(sensitiveMediaValues("explicit", undefined, 0, policy)).toEqual({ friends: 2, others: 3, servers: 2 });
  expect(sensitiveMediaValues("gore", undefined, 0, policy)).toEqual({ friends: 2, others: 3, servers: 2 });
  expect(sensitiveMediaNeedsVerification(policy, 1)).toBe(true);
  expect(sensitiveMediaNeedsVerification(policy, 2)).toBe(false);
});

test.each([3, 4])("verified and inferred adults bypass regional fallback and Show gate, status %s", (ageVerificationStatus) => {
  const policy = { ...adult, teenDefaults: 1, ageGates: 2, ageVerificationStatus };
  expect(sensitiveMediaValues("explicit", undefined, 0, policy)).toEqual({ friends: 1, others: 1, servers: 1 });
  expect(sensitiveMediaNeedsVerification(policy, 1)).toBe(false);
});

test("native options keep Block exclusive to DMs and disable the underage server row", () => {
  expect(sensitiveMediaOptions(adult, "friends")).toEqual([1, 2, 3]);
  expect(sensitiveMediaOptions(adult, "servers")).toEqual([1, 2]);
  const teen = { ...adult, nsfwAllowed: false };
  expect(sensitiveMediaOptions(teen, "others")).toEqual([2, 3]);
  expect(sensitiveMediaOptions(teen, "servers")).toEqual([2]);
  expect(sensitiveMediaDisabled(teen, "friends")).toBe(false);
  expect(sensitiveMediaDisabled(teen, "servers")).toBe(true);
});

test("self controls use own proto and active parent links, never selected teen settings", () => {
  useFamilyCenter.setState({
    activity: { teen_audit_log: { teen_user_id: "selected-teen", range_start_id: "0", actions: [], users: [], guilds: [] } },
    settings: new Map([["selected-teen", { textAndImages: { explicitContentSettings: { explicitContentFriendDm: 3, explicitContentNonFriendDm: 3, explicitContentGuilds: 2 } } }]]),
  });
  expect(render()).toContain("Show");
  expect(render()).not.toMatch(/role="combobox"[^>]*disabled/);
  useFamilyCenter.setState({ links: [guardian] });
  const managed = render();
  expect(managed.match(/role="combobox"[^>]*disabled=""/g)).toHaveLength(3);
  expect(managed).toContain("Some settings are managed by your guardian");
  useFamilyCenter.setState({ links: [{ ...guardian, link_status: 1 }] });
  expect(render()).not.toContain("Some settings are managed by your guardian");
  expect(render()).not.toMatch(/role="combobox"[^>]*disabled/);
});

test("server failures leave canonical media choices intact without retrying", async () => {
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { textAndImages: { explicitContentSettings: { explicitContentFriendDm: "BLUR", explicitContentNonFriendDm: "BLOCK", explicitContentGuilds: "SHOW" } } } });
  native.save.mockRejectedValueOnce(new Error("Forbidden"));
  await expect(setSensitiveMedia("explicit", "friends", 1)).rejects.toThrow("Forbidden");
  expect(setting("textAndImages", "explicitContentSettings", "explicitContentFriendDm")).toBe("BLUR");
  expect(native.save).toHaveBeenCalledTimes(1);
});

test("legacy wrapper settings resolve all media scopes before saving one choice", async () => {
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { textAndImages: { explicitContentFilter: { value: 2 } } } });
  await setSensitiveMedia("explicit", "friends", 2);
  expect(setting("textAndImages", "explicitContentSettings")).toEqual({ explicitContentFriendDm: 2, explicitContentNonFriendDm: 3, explicitContentGuilds: 1 });
  expect(setting("textAndImages", "explicitContentFilter")).toBe(2);
});

test("a native invalid-settings readback survives the rejected edit", async () => {
  native.save.mockImplementationOnce(async () => {
    emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { textAndImages: { explicitContentSettings: { explicitContentFriendDm: "BLOCK" } } } });
    throw new Error("Invalid settings data");
  });
  await expect(setSensitiveMedia("explicit", "friends", 1)).rejects.toThrow("Invalid settings data");
  expect(setting("textAndImages", "explicitContentSettings", "explicitContentFriendDm")).toBe("BLOCK");
  expect(render()).toContain("Block");
});

test("queued scope edits resolve unset fields against the newest accepted own snapshot", async () => {
  native.save.mockImplementationOnce(async () => {
    await Promise.resolve();
    return accept({ textAndImages: { explicitContentSettings: { explicitContentFriendDm: "BLUR", explicitContentNonFriendDm: "SHOW", explicitContentGuilds: "SHOW" } } });
  });
  await Promise.all([setSensitiveMedia("explicit", "friends", 2), setSensitiveMedia("explicit", "others", 3)]);
  expect(setting("textAndImages", "explicitContentSettings")).toEqual({ explicitContentFriendDm: 2, explicitContentNonFriendDm: 3, explicitContentGuilds: 1 });
});

test("new management locks a queued media edit without changing independent server exceptions", async () => {
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { privacy: { restrictedGuildIds: ["server-a"] } } });
  native.save.mockImplementationOnce(async () => {
    await Promise.resolve();
    useFamilyCenter.setState({ links: [guardian] });
    return accept({ status: { status: "idle" } });
  });
  const earlier = updateUserSettings({ status: { status: "idle" } });
  const media = setSensitiveMedia("gore", "friends", 2);
  await earlier;
  await expect(media).rejects.toThrow("guardian");
  expect(setting("privacy", "restrictedGuildIds")).toEqual(["server-a"]);
  expect(setting("textAndImages", "goreContentSettings")).toBeUndefined();
  expect(native.save).toHaveBeenCalledTimes(1);
});

test("a completed verification refresh cannot write another account's user snapshot", async () => {
  type Response = { status: number; body: typeof currentUser & { age_verification_status: number } };
  let finish!: (value: Response) => void;
  native.request.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve; }));
  const refresh = refreshAgeVerificationAccount();
  emit("LOGOUT", null);
  emit("READY", { user: { ...currentUser, id: "other-account" }, guilds: [], user_settings: {} });
  finish({ status: 200, body: { ...currentUser, age_verification_status: 3 } });
  await expect(refresh).rejects.toMatchObject({ name: "AbortError" });
  expect(useUserStore.getState().users.get("other-account")?.age_verification_status).toBeUndefined();
});

test("Show requests age verification without saving or inferring verification success", async () => {
  useDataRestrictions.setState({ ageGates: 2 });
  await expect(setSensitiveMedia("explicit", "friends", 1)).rejects.toBeInstanceOf(SensitiveMediaVerificationRequired);
  expect(native.save).not.toHaveBeenCalled();
  native.request.mockResolvedValueOnce({ status: 200, body: { ...currentUser, age_verification_status: 1 } });
  await refreshAgeVerificationAccount();
  await expect(setSensitiveMedia("gore", "friends", 1)).rejects.toBeInstanceOf(SensitiveMediaVerificationRequired);
  native.request.mockResolvedValueOnce({ status: 200, body: { ...currentUser, age_verification_status: 3 } });
  await refreshAgeVerificationAccount();
  await setSensitiveMedia("gore", "friends", 1);
  expect(setting("textAndImages", "goreContentSettings", "goreContentFriendDm")).toBe(1);
});
