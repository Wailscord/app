import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "../dispatcher";
import { applySpamChoice, feedbackMessage, savedSpamChoice } from "./spamRequest";

const native = vi.hoisted(() => ({ request: vi.fn(), updateUserSettings: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (s: string) => s }));
const me = { id: "1", username: "local" };
const peer = { id: "2", username: "sender" };
const item = (id: string, content: string, author = peer) => ({ id, channel_id: "8", author, type: 0, content, flags: 0 });
const variant = "_first_dm_ham_v1";
const menu = { root_node_id: "start", success_node_id: "done", version: 4, language: "fr", variant };
const active = () => true;
const aborted = { name: "AbortError" };

function ready(nonSpamRetrainingOptIn?: boolean) {
  emit("READY", { user: me, guilds: [], session_id: "gateway", auth_session_id_hash: "login", user_settings: { privacy: { nonSpamRetrainingOptIn } },
    private_channels: [{ id: "8", type: 1, is_spam: true, recipient_ids: [peer.id] }] });
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "8", kind: "initial", limit: 50,
    messages: [item("15", "much longer after the reply"), item("14", "reply", me), item("13", "hello"), item("12", "opening message"), item("11", "hi")] });
}

beforeEach(() => {
  ready();
  native.updateUserSettings.mockResolvedValue({});
});
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("confirmation alone never shares a message or changes the account setting", async () => {
  await applySpamChoice("8", { remember: false }, active);
  expect(native.request).not.toHaveBeenCalled();
  expect(native.updateUserSettings).not.toHaveBeenCalled();
  await applySpamChoice("8", { remember: true }, active);
  expect(native.updateUserSettings).toHaveBeenCalledExactlyOnceWith("1", { privacy: { nonSpamRetrainingOptIn: false } });
  expect(native.request).not.toHaveBeenCalled();
});

test("sharing sends the longest opening message reference, never its body or a later reply", async () => {
  native.request.mockResolvedValueOnce({ status: 200, body: menu }).mockResolvedValueOnce({ status: 204 });
  await applySpamChoice("8", { remember: true, forward: feedbackMessage("8") }, active);
  expect(native.request.mock.calls).toEqual([
    ["GET", "/reporting/menu/first_dm", { variant: [variant] }, undefined],
    ["POST", "/reporting/first_dm", null, { name: "first_dm", variant, channel_id: "8", message_id: "12", language: "fr", version: 4, breadcrumbs: ["start"], elements: {} }],
  ]);
  expect(native.updateUserSettings).toHaveBeenCalledExactlyOnceWith("1", { privacy: { nonSpamRetrainingOptIn: true } });
});

test("a saved opt out blocks stale consent, even for the correct sender", async () => {
  ready(false);
  expect(savedSpamChoice()).toBe(false);
  await expect(applySpamChoice("8", { remember: false, forward: feedbackMessage("8"), saved: false }, active)).rejects.toMatchObject(aborted);
  await applySpamChoice("8", { remember: false, saved: false }, active);
  expect(native.request).not.toHaveBeenCalled();
  expect(native.updateUserSettings).not.toHaveBeenCalled();
});

test.each(["login", "message", "choice", "request", "panel", "wrong variant"])("%s changes during menu load prevent forwarding", async (change) => {
  ready(true);
  let visible = true;
  native.request.mockImplementationOnce(async () => {
    if (change === "login") ready(true);
    if (change === "message") emit("MESSAGE_UPDATE", { id: "12", channel_id: "8", content: "edited opening message" });
    if (change === "choice") emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { privacy: { nonSpamRetrainingOptIn: false } } });
    if (change === "request") emit("CHANNEL_UPDATE", { id: "8", is_spam: false });
    if (change === "panel") visible = false;
    return { status: 200, body: change === "wrong variant" ? { ...menu, variant: "spam" } : menu };
  });
  const forward = feedbackMessage("8");
  await expect(applySpamChoice("8", { forward, saved: true, remember: false }, () => visible)).rejects.toMatchObject(aborted);
  expect(native.request).toHaveBeenCalledExactlyOnceWith("GET", "/reporting/menu/first_dm", { variant: [variant] }, undefined);
  expect(native.updateUserSettings).not.toHaveBeenCalled();
});
