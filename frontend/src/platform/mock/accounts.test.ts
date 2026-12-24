import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BootInfo, LoginResult, SavedAccount } from "../types";

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
});

async function open(search = "?mock&accounts=2") {
  vi.resetModules();
  vi.stubGlobal("location", new URL(search, "http://localhost/"));
  const { appCall } = await import("./app");
  const { on } = await import("./emitter");
  const boot = appCall("Boot", []) as BootInfo;
  const connection = vi.fn();
  const remote = vi.fn();
  on("discord:connection", connection);
  on("auth:remote", remote);
  return {
    appCall, boot, connection, remote,
    get saved() { return appCall("SavedAccounts", []) as SavedAccount[]; },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("closing Add Account after a scan prevents a late QR or password login", async () => {
  vi.useFakeTimers();
  const { appCall, saved, remote, connection } = await open();
  const prompt = appCall("BeginAddAccount", [saved[0].id]);
  appCall("StartRemoteAuth", [prompt, "panel"]);
  vi.advanceTimersByTime(4000);
  expect(remote).toHaveBeenLastCalledWith(expect.objectContaining({ stage: "scanned", prompt }));
  appCall("CancelAddAccount", [prompt]);
  vi.advanceTimersByTime(4000);
  expect(remote).toHaveBeenCalledTimes(2);
  expect(() => appCall("Login", ["demo", "ok", null, prompt])).toThrow(/expired/);
  expect(appCall("SavedAccounts", [])).toEqual(saved);
  expect(connection).not.toHaveBeenCalled();
});

test("hiding a QR panel cancels its pending scan without cancelling the new panel", async () => {
  vi.useFakeTimers();
  const { appCall, remote, connection } = await open("?mock&stage=login");
  appCall("StartRemoteAuth", ["", "first"]);
  vi.advanceTimersByTime(4000);
  appCall("CancelRemoteAuth", ["", "first"]);
  appCall("StartRemoteAuth", ["", "second"]);
  appCall("CancelRemoteAuth", ["", "first"]);
  vi.advanceTimersByTime(4000);
  expect(remote).toHaveBeenLastCalledWith(expect.objectContaining({ stage: "scanned", panel: "second" }));
  expect(connection).not.toHaveBeenCalled();
  appCall("CancelRemoteAuth", ["", "second"]);
  vi.advanceTimersByTime(8000);
  expect(connection).not.toHaveBeenCalled();
  expect(remote).not.toHaveBeenCalledWith(expect.objectContaining({ stage: "done" }));
});

test("an old MFA ticket and late cleanup cannot take over a replacement prompt", async () => {
  vi.useFakeTimers();
  const { appCall, saved, remote, connection } = await open();
  const old = appCall("BeginAddAccount", [saved[0].id]);
  const result = appCall("Login", ["demo", "mfa", null, old]) as LoginResult;
  const ticket = result.mfa?.ticket;
  const prompt = appCall("BeginAddAccount", [saved[0].id]);
  appCall("StartRemoteAuth", [prompt, "panel"]);
  appCall("CancelRemoteAuth", [old, "panel"]);
  appCall("CancelAddAccount", [old]);
  expect(() => appCall("SendMFASMS", [ticket, old])).toThrow(/expired/);
  expect(() => appCall("SubmitMFA", [ticket, "totp", "123456", prompt])).toThrow(/expired/);
  vi.advanceTimersByTime(8000);
  expect(remote).toHaveBeenLastCalledWith({ stage: "done", prompt, panel: "panel" });
  expect(connection).toHaveBeenCalledWith({ state: "logged-out", switching: true });
});

test("going back revokes the MFA ticket without cancelling a replacement or switching accounts", async () => {
  const { appCall, saved, connection } = await open();
  const prompt = appCall("BeginAddAccount", [saved[0].id]);
  const start = () => (appCall("Login", ["demo", "mfa", null, prompt]) as LoginResult).mfa?.ticket;
  const first = start();
  expect(() => appCall("StartRemoteAuth", [prompt, "panel"])).toThrow(/progress/);
  appCall("CancelMFA", [first, prompt]);
  expect(() => appCall("SendMFASMS", [first, prompt])).toThrow(/expired/);
  expect(() => appCall("SubmitMFA", [first, "totp", "123456", prompt])).toThrow(/expired/);
  const next = start();
  appCall("CancelMFA", [first, prompt]);
  appCall("CancelMFA", [next, "another dialog"]);
  expect(appCall("SubmitMFA", [next, "totp", "000000", prompt])).toMatchObject({ error: "Invalid two-factor code." });
  expect(appCall("SavedAccounts", [])).toEqual(saved);
  expect(connection).not.toHaveBeenCalled();
});

test.each(["retry", "captcha-unavailable"])("SMS delivery (%s) cannot sign in or replace the MFA ticket", async (sms) => {
  const { appCall, saved, connection } = await open(`?mock&accounts=2&sms=${sms}`);
  const prompt = appCall("BeginAddAccount", [saved[0].id]);
  const { mfa } = appCall("Login", ["demo", "mfa", null, prompt]) as LoginResult;
  const send = () => appCall("SendMFASMS", [mfa?.ticket, prompt, null]);
  if (sms === "retry") {
    expect(send).toThrow("Unable to send a text message.");
    expect(send()).toEqual({ phone: "**** 0141" });
  } else expect(send()).toEqual({ captcha: expect.objectContaining({ captcha_key: ["captcha-required"] }) });
  expect(appCall("SubmitMFA", [mfa?.ticket, "totp", "000000", prompt])).toMatchObject({ error: "Invalid two-factor code." });
  expect(connection).not.toHaveBeenCalled();
  expect(appCall("SavedAccounts", [])).toEqual(saved);
  appCall("CancelMFA", [mfa?.ticket, prompt]);
  expect(send).toThrow(/expired/);
});

test("a token logs in only while its prompt is open, and a refused one changes nothing", async () => {
  const { appCall, saved, connection } = await open();
  const prompt = appCall("BeginAddAccount", [saved[0].id]);
  expect(() => appCall("LoginWithToken", ["token", ""])).toThrow(/expired/);
  expect(appCall("LoginWithToken", ["wrong", prompt])).toMatchObject({ done: false, error: expect.stringContaining("accept") });
  expect(appCall("SavedAccounts", [])).toEqual(saved);
  expect(connection).not.toHaveBeenCalled();
  expect(appCall("LoginWithToken", ["token", prompt])).toEqual({ done: true });
  expect(connection).toHaveBeenCalledWith({ state: "logged-out", switching: true });
});

test("a passkey-only prompt cannot send texts or accept a code", async () => {
  const { appCall, saved, connection } = await open();
  const prompt = appCall("BeginAddAccount", [saved[0].id]);
  const { mfa } = appCall("Login", ["demo", "passkey", null, prompt]) as LoginResult;
  expect(mfa?.methods).toEqual(["webauthn"]);
  expect(() => appCall("SendMFASMS", [mfa?.ticket, prompt])).toThrow(/expired/);
  expect(() => appCall("SubmitMFA", [mfa?.ticket, "totp", "123456", prompt])).toThrow(/expired/);
  expect(connection).not.toHaveBeenCalled();
  expect(appCall("SavedAccounts", [])).toEqual(saved);
});

test("mismatched and expired accounts leave the current session intact", async () => {
  const { appCall, saved, connection } = await open("?mock&accounts=invalid");
  const [active, expired] = saved;
  expect(expired.invalid).toBe(true);
  expect(() => appCall("SwitchAccount", [active.id, active.id])).toThrow(/another/);
  expect(() => appCall("SwitchAccount", [active.id, expired.id])).toThrow(/expired/);
  expect(() => appCall("RemoveAccount", [expired.id, active.id])).toThrow(/changed/);
  expect(() => appCall("SwitchAccount", ["", active.id])).toThrow(/changed/);
  expect(() => appCall("BeginAddAccount", [expired.id])).toThrow(/changed/);
  expect(appCall("SavedAccounts", [])).toEqual(saved);
  expect(connection).not.toHaveBeenCalled();
  appCall("RemoveAccount", [active.id, active.id]);
  expect(connection).toHaveBeenCalledWith({ state: "logged-out" });
  expect(appCall("SavedAccounts", [])).toEqual([expired]);
});

test("at the limit, removing one inactive account allows one verified replacement", async () => {
  const search = "?mock&accounts=5";
  const { appCall, saved, connection } = await open(search);
  const current = saved[0].id;
  expect(() => appCall("BeginAddAccount", [current])).toThrow(/5 accounts/);
  appCall("RemoveAccount", [current, saved[2].id]);
  expect(connection).not.toHaveBeenCalled();
  const prompt = appCall("BeginAddAccount", [current]);
  const { mfa } = appCall("Login", ["demo", "mfa", null, prompt]) as LoginResult;
  appCall("SubmitMFA", [mfa?.ticket, "totp", "123456", prompt]);
  expect(() => appCall("Login", ["demo", "ok", null, prompt])).toThrow(/expired/);
  const replacement = await open(search);
  expect(replacement.boot.account?.id).toBe(saved[2].id);
  expect(replacement.saved).toEqual(saved);
});

test("removing an inactive account cancels a pending QR login", async () => {
  vi.useFakeTimers();
  const { appCall, saved, connection } = await open();
  const prompt = appCall("BeginAddAccount", [saved[0].id]);
  appCall("StartRemoteAuth", [prompt, "panel"]);
  vi.advanceTimersByTime(4000);
  appCall("RemoveAccount", [saved[0].id, saved[1].id]);
  vi.advanceTimersByTime(4000);
  expect(connection).not.toHaveBeenCalled();
  expect(appCall("SavedAccounts", [])).toEqual([saved[0]]);
});

test("an update stops a new login and still requires consent after a reload", async () => {
  vi.useFakeTimers();
  const search = "?mock&accounts=2&update=host";
  const { saved, appCall, connection } = await open(search);
  const [current, target] = saved;
  const prompt = appCall("BeginAddAccount", [current.id]);
  appCall("StartRemoteAuth", [prompt, "panel"]);
  vi.advanceTimersByTime(8000);
  expect(connection).not.toHaveBeenCalled();
  expect(() => appCall("SwitchAccount", [current.id, target.id])).toThrow(/update/);
  const reload = await open(search);
  expect(reload.boot).toMatchObject({ stage: "update-gate", account: null });
  const stale = reload.appCall("AcknowledgeUpdate", ["old"]) as BootInfo;
  expect(stale.stage).toBe("update-gate");
  const consent = reload.appCall("AcknowledgeUpdate", [reload.boot.update?.releaseSince]) as BootInfo;
  expect(consent.account?.id).toBe(current.id);
  reload.appCall("SwitchAccount", [current.id, target.id]);
  expect((await open(search)).boot.account?.id).toBe(target.id);
});

test("an unreadable installed runtime holds sign-in until a successful recheck", async () => {
  const { appCall, boot } = await open("?mock&stage=update-gate&release=installed-error&recheck=current");
  expect(boot).toMatchObject({ stage: "update-gate", account: null, update: { level: "none", errors: [expect.stringContaining("Chromium")] } });
  expect(() => appCall("SavedAccounts", [])).toThrow(/update/);
  expect(() => appCall("Login", ["demo", "ok", null, ""])).toThrow(/update/);
  expect(appCall("Boot", [])).toMatchObject({ stage: "update-gate" });
  appCall("CheckUpdates", []);
  expect(appCall("Boot", [])).toMatchObject({ stage: "login" });
  expect(appCall("SavedAccounts", [])).toEqual(expect.any(Array));
});

test("a release during sign-in holds the selected account until the latest warning is accepted", async () => {
  vi.useFakeTimers();
  const { appCall, connection } = await open("?mock&stage=login&update=installed-module");
  vi.advanceTimersByTime(2500);
  appCall("Login", ["demo", "ok", null, ""]);
  vi.advanceTimersByTime(600);
  expect(connection).toHaveBeenLastCalledWith({ state: "identifying" });
  const held = appCall("Boot", []) as BootInfo;
  expect(held).toMatchObject({ stage: "update-gate", account: null });
  appCall("CheckUpdates", []);
  expect(appCall("AcknowledgeUpdate", [held.update?.releaseSince])).toMatchObject({ stage: "update-gate" });
  vi.advanceTimersByTime(1000);
  expect(connection).not.toHaveBeenCalledWith({ state: "ready" });
  const latest = appCall("Boot", []) as BootInfo;
  expect(appCall("AcknowledgeUpdate", [latest.update?.releaseSince])).toMatchObject({ stage: "connecting" });
  vi.advanceTimersByTime(800);
  expect(connection).toHaveBeenLastCalledWith({ state: "ready" });
  expect(appCall("Boot", [])).toMatchObject({ stage: "connected" });
});

test("a launch waits for the account picker but never follows a signed-in account switch", async () => {
  const search = "?mock&stage=login&accounts=2";
  const picker = await open(`${search}#launch=/settings/appearance`);
  const [first, second] = picker.saved;
  expect(picker.appCall("TakeDesktopLink", [first.id])).toBe("");
  picker.appCall("SwitchAccount", ["", second.id]);
  const chosen = await open(search);
  expect(chosen.appCall("TakeDesktopLink", [first.id])).toBe("");
  expect(chosen.appCall("TakeDesktopLink", [second.id])).toBe("/settings/appearance");
  expect(chosen.appCall("TakeDesktopLink", [second.id])).toBe("");

  const active = await open(`${search}#launch=/channels/@me/11`);
  active.appCall("SwitchAccount", [second.id, first.id]);
  expect((await open(search)).appCall("TakeDesktopLink", [first.id])).toBe("");
});

test("switching from the picker loads a separate fixture and restores the original on return", async () => {
  const search = "?mock&stage=login&accounts=2";
  const picker = await open(search);
  const [first, second] = picker.saved;
  picker.appCall("SwitchAccount", ["", second.id]);
  const other = await open(search);
  expect(other.boot.account?.id).toBe(second.id);
  const snapshot = other.appCall("Snapshot", []);
  expect(snapshot).toMatchObject({ user: { id: second.id }, private_channels: [] });
  expect(snapshot).not.toHaveProperty("connected_accounts");
  other.appCall("SwitchAccount", [second.id, first.id]);
  const original = await open(search);
  expect(original.boot.account?.id).toBe(first.id);
  expect(original.appCall("Snapshot", [])).toMatchObject({ user: { id: first.id }, private_channels: expect.arrayContaining([expect.anything()]) });
});
