import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { DMS } from "@/platform/mock/fixtures/dms";
import { ALL_USERS, ME, U } from "@/platform/mock/fixtures/users";
import { mockState } from "@/platform/mock/state";
import { getPath } from "@/router";
import { emit, getChannel, getDMChannelId } from "@/stores";
import { addToGroupDM, createGroupDM } from "@/stores/actions/groupDM";

const { sent, sendMessage } = vi.hoisted(() => ({ sent: vi.fn(), sendMessage: vi.fn(async () => ({ status: 200, body: { id: "1", channel_id: "2", author: { id: "3" }, content: "" } })) }));
vi.mock("@/platform/native", () => {
  sent.mockImplementation((...args: Parameters<typeof request>) => request(...args));
  return {
    DiscordService: { request: sent, requestWithOptions: sent, sendMessage },
    AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
    proxied: (url: string) => url,
  };
});

const state = mockState();
const original = state.privateChannels.slice();

beforeEach(() => {
  sent.mockClear();
  sendMessage.mockClear();
  emit("READY", { user: ME, users: ALL_USERS, guilds: [], private_channels: original, relationships: state.relationships });
});

afterEach(() => {
  for (const channel of state.privateChannels.slice(original.length)) {
    state.channels.delete(channel.id);
    state.messages.delete(channel.id);
  }
  state.privateChannels = original.slice();
});

const group = (id: string) => {
  const channel = getChannel(id);
  if (!channel) throw new Error("Missing group");
  return channel;
};
const requests = () => sent.mock.calls.map(([method, path, , body]) => [method, path, body]);

test("adding a friend to a DM opens the group Discord returns and keeps the DM", async () => {
  const id = await addToGroupDM(group(DMS.nova.id), [U.ada.id], "DM Channel");
  expect(id).not.toBe(DMS.nova.id);
  expect(getPath()).toBe(`/channels/@me/${id}`);
  expect(getChannel(id)?.recipient_ids).toEqual([U.nova.id, U.ada.id]);
  expect(getChannel(DMS.nova.id)?.recipient_ids).toEqual([U.nova.id]);
});

test("people who are not friends get an invite instead of being added", async () => {
  await createGroupDM([U.nova.id, U.dax.id], "Friends", { name: "Trip" });
  const id = getPath().split("/").at(-1) ?? "";
  expect(getChannel(id)).toMatchObject({ name: "Trip", recipient_ids: [U.nova.id] });
  await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledOnce());
  expect(requests()).toContainEqual(["POST", "/users/@me/channels/group-dm-shell", { recipient_id: U.nova.id }]);
  expect(requests()).toContainEqual(["POST", `/channels/${id}/invites`, { max_age: 86400 }]);
  expect(requests().some(([, path]) => String(path).includes("/recipients/"))).toBe(false);
});

test("a group whose first recipient has a DM opens separately and keeps that DM intact", async () => {
  await createGroupDM([U.nova.id, U.ada.id], "Friends");
  const id = getPath().split("/").at(-1);
  expect(getChannel(id)).toMatchObject({ type: 3, owner_id: ME.id, recipients: [{ id: U.nova.id }, { id: U.ada.id }] });
  expect(getDMChannelId(U.nova.id)).toBe(DMS.nova.id);
});

test("adding recipients keeps successful additions without duplicates", async () => {
  await createGroupDM([U.nova.id, U.milo.id], "DM List");
  const id = state.privateChannels[original.length].id;
  await addToGroupDM(group(id), [U.ada.id], "DM Channel");
  await addToGroupDM(group(id), [U.ada.id], "DM Channel");
  const members = [U.nova.id, U.milo.id, U.ada.id];
  expect(getChannel(id)?.recipients?.map((u) => u.id)).toEqual(members);
  expect(state.channels.get(id)?.recipient_ids).toEqual(members);
});

test("the group limit includes the current user and failed creation leaves the route unchanged", async () => {
  const nine = [U.ada, U.milo, U.juno, U.lena, U.nova, U.kai, U.iris, U.sol, U.taro].map((u) => u.id);
  await createGroupDM(nine, "Friends");
  const path = getPath();
  const id = state.privateChannels[original.length].id;
  await expect(addToGroupDM(group(id), [U.rhea.id], "DM Channel")).rejects.toMatchObject({ status: 400 });
  await expect(createGroupDM([...nine, U.rhea.id], "Friends")).rejects.toMatchObject({ status: 400 });
  expect(getPath()).toBe(path);
  expect(getChannel(id)?.recipient_ids).toEqual(nine);
});
