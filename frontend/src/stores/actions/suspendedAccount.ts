import { create } from "zustand";
import { AppService } from "@/platform/native";
import type { DiscordError, SuspendedRequest } from "@/platform/types";
import type { VerificationResponse } from "./ageVerificationProvider";
import { DiscordAPIError } from "./messages";

export type AgeCheck = "none" | "loading" | "unbanned" | "others-remain" | "underage" | "underage-review" | "error";
const results: Partial<Record<number, AgeCheck>> = { 2: "unbanned", 3: "others-remain", 4: "underage", 5: "underage-review" };
const invalidToken = 20087, checkInterval = 15_000, maxChecks = 5;

interface SuspendedState { expired: boolean; check: AgeCheck }
const initial: SuspendedState = { expired: false, check: "none" };
export const useSuspendedAccount = create<SuspendedState>(() => initial);
let session = 0;

export async function suspendedRequest<T>(request: SuspendedRequest): Promise<T> {
  const current = session;
  const { status, body } = await AppService.suspendedAccount(request);
  if (current !== session) throw new DOMException("The suspended login was closed", "AbortError");
  if (status < 400) return body as T;
  const error = new DiscordAPIError(status, (body ?? {}) as DiscordError);
  if (error.code === invalidToken) useSuspendedAccount.setState({ expired: true });
  throw error;
}

export function openSuspendedAccount() {
  session++;
  useSuspendedAccount.setState(initial, true);
}

export function closeSuspendedAccount() {
  openSuspendedAccount();
  return AppService.closeSuspendedAccount();
}

export const requestSuspendedVerification = (method: number, vendor: string | number) =>
  suspendedRequest<VerificationResponse>({ action: "verify", method, vendor });

export async function watchSuspendedAge(requestedAt: number, changed: () => void) {
  const current = session;
  useSuspendedAccount.setState({ check: "loading" });
  try {
    for (let attempt = 0; attempt < maxChecks; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, attempt ? checkInterval : 2000));
      if (current !== session) return;
      const { status } = await suspendedRequest<{ status: number }>({ action: "check", requestedAt });
      const check = results[status];
      if (!check) continue;
      useSuspendedAccount.setState({ check });
      if (check === "unbanned" || check === "others-remain") changed();
      return;
    }
    useSuspendedAccount.setState({ check: "none" });
  } catch {
    if (current === session) useSuspendedAccount.setState({ check: "error" });
  }
}
