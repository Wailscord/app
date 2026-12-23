import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { Writer } from "@/platform/mock/fixtures/kit";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit, getMessage, isChannelMuted, isIgnored, mergeSettingsLocal, queueGuildSettings, setting } from "@/stores";
import { updateUserSettings } from "@/stores/actions";
import { acceptSettingsPatch } from "@/stores/actions/settingsTestServer";
import { useFamilyCenter } from "@/stores/familyCenter";
import { Permissions } from "@/utils/permissions";
import { LinkStatus, LinkType } from "@/views/familyCenter/types";
import { applyReportAction, reportActions } from "./reportFollowUpActions";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), updateUserSettings: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const room: Channel = { id: "101", type: ChannelType.GUILD_TEXT, guild_id: "100" };
const dm: Channel = { id: "201", type: ChannelType.DM, recipient_ids: [U.ada.id] };
const group: Channel = { id: "202", type: ChannelType.GROUP_DM, recipient_ids: [U.ada.id, U.nova.id] };
const parent = { user_id: U.nova.id, requestor_id: ME.id, link_type: LinkType.Parent, link_status: LinkStatus.Active, created_at: "", updated_at: "" };

function report(channel: Channel, types: string[], subtype?: string) {
  const message = new Writer(channel.id, null).say(1, "ada", "Hello");
  emit("LOAD_MESSAGES_SUCCESS", { channelId: channel.id, messages: [message], kind: "initial", limit: 50 });
  let open = true;
  return {
    message, elements: types.map((type) => ({ type })), subtype,
    close() { open = false; },
    assertCurrent() { if (!open) throw new DOMException("", "AbortError"); },
  };
}

beforeEach(() => {
  const permissions = Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY | Permissions.MANAGE_MESSAGES;
  emit("READY", { user: { ...ME, nsfw_allowed: true }, users: [U.ada, U.nova], private_channels: [dm, group], linked_users: [],
    guilds: [{ id: "100", roles: [{ id: "100", permissions: String(permissions) }], channels: [room], members: [{ user: ME, roles: [] }] }],
    user_settings: { textAndImages: { dmSpamFilterV2: "DISABLED" } } });
  service.updateUserSettings.mockImplementation(acceptSettingsPatch);
  service.request.mockResolvedValue({ status: 204 });
  service.requestWithOptions.mockResolvedValue({ status: 204 });
});

afterEach(() => {
  emit("LOGOUT", null);
  vi.resetAllMocks();
});

test("ignore replaces mute and a blocked author cannot be ignored or blocked again", async () => {
  const scope = report(room, ["ignore_users", "mute_users", "block_users"]);
  expect(reportActions(scope)).toMatchObject({ ignore: true, mute: undefined });
  await expect(applyReportAction(scope, "mute")).rejects.toThrow();
  emit("RELATIONSHIP_ADD", { id: U.ada.id, type: 2 });
  await expect(applyReportAction(scope, "ignore")).rejects.toThrow();
  await expect(applyReportAction(scope, "block")).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("a closing report retains the accepted ignore but cannot signal UI success or issue a second action", async () => {
  const scope = report(room, ["ignore_users", "block_users"]);
  const result = applyReportAction(scope, "ignore");
  scope.close();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(isIgnored(U.ada.id)).toBe(true);
  await expect(applyReportAction(scope, "block")).rejects.toMatchObject({ name: "AbortError" });
  expect(service.requestWithOptions).toHaveBeenCalledTimes(1);
});

test("mute only affects the author's existing DM and does not create one", async () => {
  const scope = report(group, ["block_users", "mute_users"]);
  await applyReportAction(scope, "mute");
  expect(isChannelMuted(null, dm.id)).toBe(true);
  expect(isChannelMuted(null, group.id)).toBe(false);
  expect(service.request).toHaveBeenCalledWith("PATCH", "/users/@me/guilds/@me/settings", null, { channel_overrides: { [dm.id]: { muted: true } } });
  emit("CHANNEL_DELETE", dm);
  await expect(applyReportAction(scope, "mute")).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("a queued mute rolls back when the report closes before its turn", async () => {
  const scope = report(room, ["block_users", "mute_users"]);
  const previous = queueGuildSettings(null, () => ({ suppress_everyone: true }), async () => null);
  const pending = applyReportAction(scope, "mute");
  scope.close();
  await previous;
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(isChannelMuted(null, dm.id)).toBe(false);
  expect(service.request).not.toHaveBeenCalled();
});

test("delete requires a server offer, a live message and current management permission outside DMs", async () => {
  await expect(applyReportAction(report(dm, ["delete_message"]), "delete")).rejects.toThrow();
  await expect(applyReportAction(report(room, ["block_users"]), "delete")).rejects.toThrow();
  const scope = report(room, ["delete_message"]);
  expect(reportActions(scope)?.delete).toBe(true);
  emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: String(Permissions.MANAGE_MESSAGES) }] });
  await expect(applyReportAction(scope, "delete")).rejects.toThrow();
  emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [] });
  await applyReportAction(scope, "delete");
  expect(getMessage(room.id, scope.message.id)).toBeUndefined();
  await expect(applyReportAction(scope, "delete")).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(service.request).toHaveBeenCalledWith("DELETE", `/channels/${room.id}/messages/${scope.message.id}`, null, undefined);
});

test("spam requires a settings offer, spam subtype, private channel and disabled filter", async () => {
  for (const scope of [report(room, ["settings_upsells"], "sub_spam"), report(dm, [], "sub_spam"), report(dm, ["settings_upsells"], "sub_gore")]) {
    await expect(applyReportAction(scope, "spam")).rejects.toThrow();
  }
  const scope = report(group, ["settings_upsells"], "sub_spam");
  await applyReportAction(scope, "spam");
  expect(setting("textAndImages")).toEqual({ dmSpamFilterV2: "NON_FRIENDS" });
  await expect(applyReportAction(scope, "spam")).rejects.toThrow();
  expect(service.updateUserSettings).toHaveBeenCalledTimes(1);
});

test("blur uses the latest accepted media choices and only changes Show for the reported kind", async () => {
  const scope = report(room, ["settings_upsells"], "sub_unsolicited_porn");
  const previous = updateUserSettings({ textAndImages: {
    explicitContentSettings: { explicitContentFriendDm: "BLOCK", explicitContentNonFriendDm: "SHOW", explicitContentGuilds: "SHOW" },
    goreContentSettings: { goreContentFriendDm: "SHOW" },
  } });
  await Promise.all([previous, applyReportAction(scope, "explicit")]);
  expect(setting("textAndImages")).toEqual({
    dmSpamFilterV2: "DISABLED", goreContentSettings: { goreContentFriendDm: "SHOW" },
    explicitContentSettings: { explicitContentFriendDm: 3, explicitContentNonFriendDm: 2, explicitContentGuilds: 2 },
  });
  expect(reportActions(scope)?.settings).toBeUndefined();
});

test("a teen's filter waits for family policy and leaves locked server choices and blocked DMs alone", async () => {
  emit("USER_UPDATE", { ...ME, nsfw_allowed: false });
  const scope = report(dm, ["settings_upsells"], "sub_gore");
  mergeSettingsLocal({ textAndImages: { goreContentSettings: { goreContentFriendDm: 1, goreContentNonFriendDm: 3, goreContentGuilds: 1 } } });
  useFamilyCenter.setState({ linksInitialized: false });
  await expect(applyReportAction(scope, "gore")).rejects.toThrow();
  expect(service.updateUserSettings).not.toHaveBeenCalled();
  useFamilyCenter.setState({ linksInitialized: true });
  await applyReportAction(scope, "gore");
  expect(setting("textAndImages", "goreContentSettings")).toEqual({ goreContentFriendDm: 2, goreContentNonFriendDm: 3, goreContentGuilds: 1 });
  expect(reportActions(scope)?.settings).toBeUndefined();
});

test("managed media cannot be changed even if a guardian link activates while Apply is queued", async () => {
  const scope = report(room, ["settings_upsells"], "sub_glorifying_violence");
  mergeSettingsLocal({ textAndImages: { goreContentSettings: { goreContentFriendDm: "SHOW" } } });
  const previous = updateUserSettings({ status: { status: "idle" } });
  const pending = applyReportAction(scope, "gore");
  useFamilyCenter.setState({ links: [parent] });
  await previous;
  await expect(pending).rejects.toThrow();
  expect(reportActions(scope)?.settings).toBeUndefined();
  expect(setting("textAndImages", "goreContentSettings", "goreContentFriendDm")).toBe("SHOW");
  expect(service.updateUserSettings).toHaveBeenCalledTimes(1);
});
