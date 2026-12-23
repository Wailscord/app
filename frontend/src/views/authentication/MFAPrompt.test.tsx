import type { ReactElement } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import type { MFAStepUpChallenge, MFAVerification } from "@/platform/types";
import { promptForMFA } from "./MFAPrompt";

const overlay = vi.hoisted(() => ({ close: vi.fn(), render: undefined as undefined | (() => unknown) }));
vi.mock("@/views/menus/shared", () => ({ openModal: (render: () => unknown) => { overlay.render = render; return overlay.close; } }));
vi.mock("@/stores/actions/messages", () => ({ api: vi.fn() }));
vi.mock("@/components/common", () => ({ Modal: () => null }));
vi.mock("./MFAForm", () => ({ MFAForm: () => null }));
vi.mock("@/i18n", () => ({ t: (key: string) => key }));

const challenge: MFAStepUpChallenge = { ticket: "mfa-ticket", methods: [{ type: "totp" }] };
const proof: MFAVerification = { ticket: "mfa-ticket", mfa_type: "totp", data: "123456" };
function prompt() {
  if (!overlay.render) throw new Error("The MFA overlay did not open");
  return (overlay.render() as ReactElement<{ verify: (proof: MFAVerification) => Promise<unknown>; cancel: () => void; signal: AbortSignal }>).props;
}
beforeEach(() => { overlay.close.mockClear(); overlay.render = undefined; });

test("finish errors leave the prompt open for retry and only the real retry response resolves it", async () => {
  const failure = new Error("Invalid two-factor code");
  const response = { accountUpdated: true };
  const verify = vi.fn().mockRejectedValueOnce(failure).mockResolvedValueOnce(response);
  const result = promptForMFA(challenge, verify, new AbortController().signal);
  const dialog = prompt();
  await expect(dialog.verify(proof)).rejects.toBe(failure);
  expect(overlay.close).not.toHaveBeenCalled();
  await dialog.verify({ ...proof, data: "654321" });
  await expect(result).resolves.toBe(response);
  expect(dialog.signal.aborted).toBe(true);
});

test("abort discards an in-flight response and clears the dialog lifetime", async () => {
  const deferred: { finish?: (value: string) => void } = {};
  const pending = new Promise<string>((resolve) => { deferred.finish = resolve; });
  const controller = new AbortController();
  const result = promptForMFA(challenge, () => pending, controller.signal);
  const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
  const dialog = prompt();
  const attempt = dialog.verify(proof);
  controller.abort();
  await rejected;
  expect(dialog.signal.aborted).toBe(true);
  expect(overlay.close).toHaveBeenCalledOnce();
  if (!deferred.finish) throw new Error("The pending verification has no resolver");
  deferred.finish("late response");
  await expect(attempt).rejects.toMatchObject({ name: "AbortError" });
});

test("cancel rejects with AbortError without verifying", async () => {
  const verify = vi.fn();
  const result = promptForMFA(challenge, verify, new AbortController().signal);
  const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
  prompt().cancel();
  await rejected;
  expect(verify).not.toHaveBeenCalled();
});

test("an already aborted request never opens a prompt", async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(promptForMFA(challenge, vi.fn(), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(overlay.render).toBeUndefined();
});
