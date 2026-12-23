import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { AppService, DiscordService as service } from "@/platform/native";

const bridge = vi.hoisted(() => {
  vi.stubGlobal("location", { search: "" });
  return { call: vi.fn() };
});
vi.mock("@wailsio/runtime", () => ({ Call: { ByName: bridge.call }, Events: { On: vi.fn() } }));

beforeAll(() => { vi.unstubAllGlobals(); });
afterEach(() => { vi.clearAllMocks(); });

function pendingNativeCall() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((finish, fail) => { resolve = finish; reject = fail; });
  const cancel = vi.fn(async () => { reject(new DOMException("Native request canceled", "AbortError")); });
  bridge.call.mockReturnValue(Object.assign(promise, { cancel }));
  return { resolve, cancel };
}

test("leaving the connection panel cancels the native provider handoff", async () => {
  const pending = pendingNativeCall(), controller = new AbortController();
  const result = AppService.startProviderConnection("10", "session", "device", "youtube", "", controller.signal);
  const canceled = expect(result).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  pending.resolve(undefined);
  await canceled;
  expect(pending.cancel).toHaveBeenCalledOnce();
});

test("covering an app cancels its toast reader even if a notice is already in transit", async () => {
  const pending = pendingNativeCall(), controller = new AbortController();
  const result = AppService.nextMainActivityToast("room", controller.signal);
  const canceled = expect(result).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  pending.resolve({ type: "success", message: "Too late" });
  await canceled;
  expect(pending.cancel).toHaveBeenCalledOnce();
});

test("an image approval cannot start after dismissal or deliver a late reply to a replacement Activity", async () => {
  const pending = pendingNativeCall(), controller = new AbortController();
  const upload = AppService.uploadMainActivityImage("host", "request", "R0lGODlh", controller.signal);
  const canceled = expect(upload).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  pending.resolve(undefined);
  await canceled;
  expect(pending.cancel).toHaveBeenCalledOnce();
  await expect(AppService.uploadMainActivityImage("host", "new", "R0lGODlh", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(bridge.call).toHaveBeenCalledTimes(1);
});

test("a Whiteboard reload cancels the bridge even if the renewed ticket is already in transit", async () => {
  const pending = pendingNativeCall(), controller = new AbortController();
  const read = service.refreshBoardTicket("10", "frame-lease", controller.signal);
  const canceled = expect(read).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  pending.resolve({ status: 200, body: { ticket: "stale" } });
  await canceled;
  expect(pending.cancel).toHaveBeenCalledOnce();
});

test("a queued entitlement cannot reach a replacement Whiteboard document", async () => {
  const pending = pendingNativeCall(), controller = new AbortController();
  const read = service.nextBoardGrant("10", "frame-lease", controller.signal);
  const canceled = expect(read).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  pending.resolve({ name: "ENTITLEMENT_CREATE", subscription: "old", entitlement: { id: "9" } });
  await canceled;
  expect(pending.cancel).toHaveBeenCalledOnce();
});

test("a frame reload cancels its own native lease observer before accepting a late withdrawal", async () => {
  const pending = pendingNativeCall(), controller = new AbortController();
  const result = service.waitEmbeddedActivityEnd("10", "frame-lease", controller.signal);
  const canceled = expect(result).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  pending.resolve(undefined);
  await canceled;
  expect(pending.cancel).toHaveBeenCalledOnce();
});

test.each(["create", "share"])("dismissing the %s approval cancels the document-bound room request", async flow => {
  bridge.call.mockResolvedValueOnce({ stage: "connected", paymentSDKDocument: "local-document" });
  await AppService.boot();
  const pending = pendingNativeCall(), controller = new AbortController();
  const target = { applicationId: "42", sourceChannelId: "8", sourceInstanceId: "gc:8:12", channelId: "8", instanceId: "gc:8:12",
    audience: { type: flow === "create" ? 2 : 0, guildId: "2" } };
  const request = flow === "create" ? AppService.createActivityRoomLink("lease", target,
    { max_age: 86400, max_uses: 0, temporary: false }, controller.signal) : AppService.shareActivityRoomLink("lease", target, controller.signal);
  expect(bridge.call.mock.calls.at(-1)?.at(-1)).toBe("local-document");
  const canceled = expect(request).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  pending.resolve("late-link");
  await canceled;
  expect(pending.cancel).toHaveBeenCalledOnce();
});
for (const flow of ["image", "preview", "moment"] as const) {
  test(`${flow} upload cancellation rejects even when a native result arrives afterward`, async () => {
    const pending = pendingNativeCall(), controller = new AbortController();
    const file = { name: "drawing.gif", contentType: "image/gif", data: "R0lGODlh" };
    const upload = flow === "image"
      ? service.uploadEmbeddedActivityImage("10", "frame-lease", "101", file, controller.signal)
      : flow === "preview" ? service.previewEmbeddedActivityMoment("10", "frame-lease", "moment", "https://cdn.discordapp.com/image.png", controller.signal)
      : service.sendEmbeddedActivityMoment("10", "frame-lease", "moment", "201", { type: 1, recipientIds: ["11"] }, controller.signal);
    const canceled = expect(upload).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    pending.resolve({ status: 200, body: { attachment: { url: "https://cdn.discordapp.com/attachments/101/drawing.gif" } } });
    await canceled;
    expect(pending.cancel).toHaveBeenCalledOnce();
  });

  test(`${flow} upload canceled before dispatch cannot start a native request`, async () => {
    const controller = new AbortController(); controller.abort();
    const file = { name: "drawing.gif", contentType: "image/gif", data: "R0lGODlh" };
    const upload = flow === "image"
      ? service.uploadEmbeddedActivityImage("10", "frame-lease", "101", file, controller.signal)
      : flow === "preview" ? service.previewEmbeddedActivityMoment("10", "frame-lease", "moment", "https://cdn.discordapp.com/image.png", controller.signal)
      : service.sendEmbeddedActivityMoment("10", "frame-lease", "moment", "201", { type: 1, recipientIds: ["11"] }, controller.signal);
    await expect(upload).rejects.toMatchObject({ name: "AbortError" });
    expect(bridge.call).not.toHaveBeenCalled();
  });
}
