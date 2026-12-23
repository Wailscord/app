import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { APIResponse, MFAStepUpChallenge, MFAVerification } from "@/platform/types";
import { useUserStore } from "../user";
import { readMFAStepUpChallenge, withMFA } from "./mfa";

const presentation = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: presentation }));
const challenge: MFAStepUpChallenge = { ticket: "server-issued-ticket", methods: [{ type: "totp" }, { type: "password" }] };
const required: APIResponse = { status: 401, body: { code: 60003, mfa: challenge } };
const proof: MFAVerification = { ticket: challenge.ticket, mfa_type: "totp", data: "123456" };

beforeEach(() => {
  presentation.mockReset();
  useUserStore.setState({ currentUserId: "account-one", authSession: { hash: "current" } });
});
afterEach(() => { useUserStore.setState({ currentUserId: null, authSession: null }); });

test("only native MFA-required errors expose supported methods in server order", () => {
  expect(readMFAStepUpChallenge({ status: 200, body: required.body })).toBeNull();
  for (const mfa of [true, {}, { ticket: "", methods: [{ type: "totp" }] }, { ticket: "t", methods: [{ type: "unknown" }] }]) {
    expect(readMFAStepUpChallenge({ status: 401, body: { code: 60003, mfa } })).toBeNull();
  }
  expect(readMFAStepUpChallenge({ status: 401, body: { code: 60003, mfa: { ticket: "t", methods: [
    { type: "unknown" }, { type: "webauthn", challenge: "native-request-options", unrelated: "discard" }, { type: "totp" },
  ] } } })).toEqual({ ticket: "t", methods: [{ type: "webauthn", challenge: "native-request-options" }, { type: "totp" }] });
});

test("ordinary results retain status and never open a verification dialog", async () => {
  const response = { status: 202, body: { retry_after: 1 } };
  await expect(withMFA(async () => response)).resolves.toBe(response);
  expect(presentation).not.toHaveBeenCalled();
});

test("the genuine retry result resolves without a synthetic authentication result", async () => {
  const response = { status: 200, body: { username: "canonical" } };
  const operation = vi.fn().mockResolvedValueOnce(required).mockResolvedValueOnce(response);
  presentation.mockImplementation(async (_challenge, verify) => verify(proof));
  await expect(withMFA(operation)).resolves.toBe(response);
  expect(operation).toHaveBeenNthCalledWith(2, proof);
  expect(operation).toHaveBeenCalledTimes(2);
});

test("finish-stage and invalid-proof errors stay retryable while original action errors leave the dialog", async () => {
  const forbidden = { status: 403, body: { code: 50013, message: "Missing Permissions" } };
  const operation = vi.fn().mockResolvedValueOnce(required)
    .mockResolvedValueOnce({ status: 0, mfaError: true, body: { message: "The proof service is offline" } })
    .mockResolvedValueOnce({ status: 400, body: { code: 60008, message: "Invalid code" } })
    .mockResolvedValueOnce(forbidden);
  presentation.mockImplementation(async (_challenge, verify) => {
    await expect(verify(proof)).rejects.toThrow("proof service is offline");
    await expect(verify(proof)).rejects.toThrow("Invalid code");
    return verify(proof);
  });
  await expect(withMFA(operation)).resolves.toBe(forbidden);
  expect(operation).toHaveBeenCalledTimes(4);
});

test("a canceled prompt never sends the original action again", async () => {
  const operation = vi.fn().mockResolvedValue(required);
  presentation.mockRejectedValue(new DOMException("Canceled", "AbortError"));
  await expect(withMFA(operation)).rejects.toMatchObject({ name: "AbortError" });
  expect(operation).toHaveBeenCalledOnce();
});

test("the dialog cannot submit a ticket or method the server did not offer", async () => {
  const operation = vi.fn().mockResolvedValueOnce(required).mockResolvedValueOnce({ status: 200, body: null });
  presentation.mockImplementation(async (_challenge, verify) => {
    await expect(verify({ ...proof, ticket: "another-ticket" })).rejects.toThrow("not offered");
    await expect(verify({ ...proof, mfa_type: "sms" })).rejects.toThrow("not offered");
    return verify(proof);
  });
  await withMFA(operation);
  expect(operation).toHaveBeenCalledTimes(2);
});

test("closing the initiating panel aborts an open challenge and blocks late proof", async () => {
  const controller = new AbortController();
  const operation = vi.fn().mockResolvedValue(required);
  presentation.mockImplementation(async (_challenge, verify, signal: AbortSignal) => {
    controller.abort();
    expect(signal.aborted).toBe(true);
    return verify(proof);
  });
  await expect(withMFA(operation, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  await expect(withMFA(operation, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(operation).toHaveBeenCalledOnce();
});

test("account-session replacement aborts an open prompt and forbids its late verification", async () => {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  let verifyLate!: (proof: MFAVerification) => Promise<APIResponse>;
  presentation.mockImplementation((_challenge, verify, signal: AbortSignal) => {
    verifyLate = verify;
    open();
    return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new DOMException("Changed", "AbortError")), { once: true }));
  });
  const operation = vi.fn().mockResolvedValue(required);
  const pending = withMFA(operation);
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await opened;
  useUserStore.setState({ authSession: { hash: "replacement" } });
  await rejected;
  await expect(verifyLate(proof)).rejects.toMatchObject({ name: "AbortError" });
  expect(operation).toHaveBeenCalledOnce();
});
