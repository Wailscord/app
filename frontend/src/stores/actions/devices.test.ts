import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mockTransport, request } from "@/platform/mock";
import { currentDeviceHash } from "@/platform/mock/rest/devices";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as state from "@/platform/mock/state";
import { emit } from "../dispatcher";
import { fetchDevices, logoutDevices } from "./devices";

const service = vi.hoisted(() => ({ request: vi.fn(), logoutDevices: vi.fn() }));
const presentation = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: presentation }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

beforeEach(() => {
  presentation.mockReset();
  vi.spyOn(state, "mockState").mockReturnValue(state.createState());
  service.request.mockReset().mockImplementation(request);
  service.logoutDevices.mockReset().mockImplementation((...args) => mockTransport.call("DiscordService", "LogoutDevices", args));
  emit("READY", buildSnapshot(state.mockState()));
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("the current device is never a logout target, even when it isn't listed first", async () => {
  const list = await fetchDevices();
  expect(list.current?.hash).toBe(currentDeviceHash);
  expect(list.others.map((row) => row.os)).toEqual(["iOS", "Windows"]);
  await expect(logoutDevices(list, list.current)).rejects.toThrow();
  expect(service.logoutDevices).not.toHaveBeenCalled();
  const after = await logoutDevices(list, list.others[1]);
  expect(after.others).toEqual([list.others[0]]);
  expect(await fetchDevices()).toEqual(after);
  const remaining = await logoutDevices(after);
  expect(remaining).toMatchObject({ current: list.current, others: [] });
  expect(await fetchDevices()).toEqual(remaining);
});

test("a rotation invalidates pending lists and open logout prompts", async () => {
  const list = await fetchDevices();
  const pending = fetchDevices();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: list.others[0].hash });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await expect(logoutDevices(list)).rejects.toThrow();
  expect((await fetchDevices()).current).toEqual(list.others[0]);
  emit("AUTH_SESSION_CHANGE", {});
  const unknown = await fetchDevices();
  expect(unknown.current).toBeUndefined();
  await expect(logoutDevices(unknown)).rejects.toThrow();
  expect(service.logoutDevices).not.toHaveBeenCalled();
});

test("a restored session hash cannot revive an earlier logout selection", async () => {
  const list = await fetchDevices();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: currentDeviceHash });
  await expect(logoutDevices(list, list.others[0])).rejects.toThrow("Refresh");
  expect(service.logoutDevices).not.toHaveBeenCalled();
});

test("a late challenge cannot open verification after the device panel closes", async () => {
  const list = await fetchDevices();
  const controller = new AbortController();
  service.logoutDevices.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "pending", methods: [{ type: "totp" }] } } });
  const result = logoutDevices(list, undefined, controller.signal);
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(presentation).not.toHaveBeenCalled();
  expect(await fetchDevices()).toEqual(list);
});

test("a redirect is not a successful device logout", async () => {
  const list = await fetchDevices();
  service.logoutDevices.mockResolvedValueOnce({ status: 302, body: null });
  await expect(logoutDevices(list)).rejects.toMatchObject({ status: 302 });
  expect(await fetchDevices()).toEqual(list);
});

test("a verification challenge leaves every device signed in", async () => {
  const list = await fetchDevices();
  service.logoutDevices.mockResolvedValueOnce({ status: 401, body: { code: 60003 } });
  await expect(logoutDevices(list)).rejects.toMatchObject({ code: 60003 });
  expect(await fetchDevices()).toEqual(list);
});

test("ambiguous device identifiers never produce an actionable list", async () => {
  for (const hash of ["", currentDeviceHash]) {
    service.request.mockResolvedValueOnce({ status: 200, body: { user_sessions: [{ id_hash: currentDeviceHash }, { id_hash: hash }] } });
    await expect(fetchDevices()).rejects.toThrow("Invalid device list");
  }
});

test("MFA retry keeps all devices signed in until a valid proof authorizes the selected logout", async () => {
  vi.stubGlobal("location", new URL("https://localhost/?devices=mfa"));
  const list = await fetchDevices();
  presentation.mockImplementation(async (challenge, verify) => {
    const proof = { ticket: challenge.ticket, mfa_type: "totp", data: "000000" };
    await expect(verify(proof)).rejects.toThrow("Invalid verification");
    expect(await fetchDevices()).toEqual(list);
    return verify({ ...proof, data: "123456" });
  });
  await logoutDevices(list, list.others[0]);
  const after = await fetchDevices();
  expect(after.current).toEqual(list.current);
  expect(after.others).toEqual([list.others[1]]);
});

test("canceling MFA never signs out a device", async () => {
  vi.stubGlobal("location", new URL("https://localhost/?devices=mfa"));
  const list = await fetchDevices();
  presentation.mockRejectedValue(new DOMException("Canceled", "AbortError"));
  await expect(logoutDevices(list)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.logoutDevices).toHaveBeenCalledOnce();
  expect(await fetchDevices()).toEqual(list);
});
