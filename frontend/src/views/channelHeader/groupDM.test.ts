import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Channel } from "@/discord/types";
import { request } from "@/platform/mock";
import { DMS } from "@/platform/mock/fixtures/dms";
import { ALL_USERS, ME, U } from "@/platform/mock/fixtures/users";
import { media } from "@/platform/mock/media";
import { mockState } from "@/platform/mock/state";
import { canManageGroupDMRecipient, removeGroupDMRecipient, updateGroupDM } from "@/stores/actions/people";
import { getChannel } from "@/stores/channel";
import { emit } from "@/stores/dispatcher";
import { channelIconURL } from "@/utils/cdn";

const nativeRequest = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({
  DiscordService: { request: nativeRequest },
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => media(new URL(url)),
}));

const group = DMS.unnamed;
const path = `/channels/${group.id}`;
const icon = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

beforeEach(() => {
  nativeRequest.mockReset().mockImplementation(request);
  emit("READY", { user: ME, users: ALL_USERS, guilds: [], private_channels: [group, DMS.weekend, DMS.nova] });
});

afterEach(() => {
  const state = mockState();
  state.privateChannels[state.privateChannels.findIndex((c) => c.id === group.id)] = group;
  state.channels.set(group.id, group);
});

test("appearance updates use the returned icon hash and clearing both fields restores the default icon", async () => {
  const original = channelIconURL(group);
  await updateGroupDM(group.id, { name: "Planning", icon });
  const saved = getChannel(group.id);
  if (!saved) throw new Error("Missing group after edit");
  expect(saved.name).toBe("Planning");
  expect(saved.icon).not.toBe(icon);
  expect(channelIconURL(saved, 20)).toBe(icon);
  expect(channelIconURL(saved, 80)).toBe(icon);
  await updateGroupDM(group.id, { name: null, icon: null });
  const cleared = getChannel(group.id);
  if (!cleared) throw new Error("Missing group after reset");
  expect(cleared).toMatchObject({ name: null, icon: null, owner_id: ME.id });
  expect(channelIconURL(cleared)).toBe(original);
});

test("a removed recipient cannot become owner and transferring to a remaining member revokes both owner actions", async () => {
  await removeGroupDMRecipient(group.id, U.ada);
  expect(getChannel(group.id)).toMatchObject({ recipients: [U.kai], recipient_ids: [U.kai.id] });
  expect(request("GET", path, null, null).body).toMatchObject({ recipient_ids: [U.kai.id] });
  await expect(updateGroupDM(group.id, { owner_id: U.ada.id })).rejects.toThrow();
  await updateGroupDM(group.id, { owner_id: U.kai.id });
  expect(getChannel(group.id)?.owner_id).toBe(U.kai.id);
  await expect(removeGroupDMRecipient(group.id, U.kai)).rejects.toThrow();
  expect(request("DELETE", `${path}/recipients/${U.kai.id}`, null, null).status).toBe(403);
  expect(request("PATCH", path, null, { owner_id: ME.id }).status).toBe(403);
  await updateGroupDM(group.id, { name: "Still a member" });
  expect(getChannel(group.id)).toMatchObject({ name: "Still a member", owner_id: U.kai.id });
});

test("self, outsiders, another owner's group and ordinary DMs do not offer owner actions", async () => {
  expect(canManageGroupDMRecipient({ ...group, recipients: [ME] }, ME.id)).toBe(false);
  expect(canManageGroupDMRecipient(group, U.nova.id)).toBe(false);
  expect(canManageGroupDMRecipient(DMS.weekend, U.milo.id)).toBe(false);
  expect(canManageGroupDMRecipient({ ...DMS.nova, owner_id: ME.id }, U.nova.id)).toBe(false);
  await expect(updateGroupDM(DMS.nova.id, { name: "Invalid" })).rejects.toThrow();
  await expect(removeGroupDMRecipient(DMS.weekend.id, U.milo)).rejects.toThrow();
  expect(nativeRequest).not.toHaveBeenCalled();
});

test("rejected changes do not discard the current name or recipient list", async () => {
  await expect(updateGroupDM(group.id, { name: "Draft", icon: "bad" })).rejects.toThrow("Invalid group icon");
  nativeRequest.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(removeGroupDMRecipient(group.id, U.ada)).rejects.toThrow("Denied");
  expect(getChannel(group.id)).toMatchObject({ name: null, recipient_ids: [U.kai.id, U.ada.id] });
  expect(request("GET", path, null, null).body).toMatchObject({ name: null, icon: null });
});

test("a late appearance response cannot roll back a newer name or restore a removed recipient", async () => {
  const pending = updateGroupDM(group.id, { name: "Earlier" });
  emit("CHANNEL_UPDATE", { id: group.id, name: "Later" });
  emit("CHANNEL_RECIPIENT_REMOVE", { channel_id: group.id, user: U.ada });
  await pending;
  expect(getChannel(group.id)).toMatchObject({ name: "Later", recipient_ids: [U.kai.id] });
});

test("the group patch route leaves thread metadata edits to the thread handler", () => {
  const state = mockState();
  const thread = [...state.channels.values()].find((c) => c.thread_metadata != null);
  if (!thread?.thread_metadata) throw new Error("Missing fixture thread");
  const copy = structuredClone(thread);
  state.channels.set(thread.id, copy);
  try {
    const locked = !thread.thread_metadata.locked;
    const result = request("PATCH", `/channels/${thread.id}`, null, { locked });
    expect((result.body as Channel).thread_metadata?.locked).toBe(locked);
  } finally {
    state.channels.set(thread.id, thread);
  }
});
