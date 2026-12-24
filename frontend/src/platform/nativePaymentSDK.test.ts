import { beforeEach, expect, test, vi } from "vitest";

const native = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@wailsio/runtime", () => ({ Call: { ByName: native.call }, Events: { On: () => () => {} } }));
beforeEach(() => { vi.resetModules(); native.call.mockReset(); });

test("payment SDK startup cannot acquire authority before native bootstrap", async () => {
  const { AppService } = await import("./native");
  await expect(AppService.startPaymentSDKHost("account", "session", "stripe")).rejects.toThrow("initialized native document");
  await expect(AppService.startCaptchaHost("hcaptcha", "", "", "", "")).rejects.toThrow("initialized native document");
  await expect(AppService.launchableGame("10", "session", ["20", "30"])).rejects.toThrow("initialized native document");
  await expect(AppService.gameJoinDestination("10", "session", "42")).rejects.toThrow("initialized native document");
  await expect(AppService.joinGame("10", "session", { destination: "local", target: { userId: "20", applicationId: "42",
    partyId: "party", activitySessionId: "game" } })).rejects.toThrow("initialized native document");
  await expect(AppService.askToJoinGame("10", "session", { userId: "20", applicationId: "42",
    partyId: "party", activitySessionId: "game" })).rejects.toThrow("initialized native document");
  await expect(AppService.sendGameInvite("10", "session", { channelId: "20", messageId: "30", applicationId: "42",
    partyId: "party", activitySessionId: "game" })).rejects.toThrow("initialized native document");
  await expect(AppService.sendSpotifyInvite("10", "session", { channelId: "20", audience: { type: 1, recipientIds: ["30"] },
    syncId: "6kkwzB6hXLIONkEk9JciA6", activitySessionId: "" })).rejects.toThrow("initialized native document");
  await expect(AppService.askToStream("10", "session", "call", { channelId: "20", userId: "30",
    voiceSessionId: "peer" })).rejects.toThrow("initialized native document");
  const target = { applicationId: "42", sourceChannelId: "8", sourceInstanceId: "gc:8:12", channelId: "8", instanceId: "gc:8:12",
    audience: { type: 0, guildId: "2" } };
  const signal = new AbortController().signal;
  await expect(AppService.shareActivityRoomLink("host", target, signal)).rejects.toThrow("initialized native document");
  await expect(AppService.createActivityRoomLink("host", target, { max_age: 86400, max_uses: 0, temporary: false }, signal))
    .rejects.toThrow("initialized native document");
  await expect(AppService.runningGame("10", "session", "42")).rejects.toThrow("initialized native document");
  expect(native.call).not.toHaveBeenCalled();
});

test("native bootstrap capability stays private while authorizing its document's SDK host", async () => {
  native.call.mockImplementation(async (method: string, ...args: unknown[]) => {
    if (method.endsWith(".Boot")) return { stage: "update-gate", paymentSDKDocument: "private-document-capability" };
    if (method.endsWith(".AcknowledgeUpdate")) return { stage: "connected" };
    if (method.endsWith(".StartPaymentSDKHost")) {
      if (args[3] !== "private-document-capability") throw new Error("Unbound native document");
      return { id: "authorized-lease", url: "http://127.0.0.1:49152/lease/index.html", origin: "http://127.0.0.1:49152" };
    }
    throw new Error(`Unexpected native method ${method}`);
  });
  const { AppService } = await import("./native");
  const boot = await AppService.boot();
  expect(boot).toMatchObject({ stage: "update-gate" });
  expect(boot).not.toHaveProperty("paymentSDKDocument");
  const acknowledged = await AppService.acknowledgeUpdate("release", false);
  expect(acknowledged).not.toHaveProperty("paymentSDKDocument");
  expect(await AppService.startPaymentSDKHost("account", "session", "stripe")).toMatchObject({ id: "authorized-lease" });
});

test("a bootstrap without native document authority does not enable payment SDKs", async () => {
  native.call.mockResolvedValue({ stage: "connected", paymentSDKDocument: "" });
  const { AppService } = await import("./native");
  expect(await AppService.boot()).not.toHaveProperty("paymentSDKDocument");
  await expect(AppService.startPaymentSDKHost("account", "session", "stripe")).rejects.toThrow("initialized native document");
});
