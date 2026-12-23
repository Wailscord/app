import type { CurrentUser } from "@/discord/types";
import { useDataRestrictions } from "../dataRestrictions";
import { emit, onDispatch } from "../dispatcher";
import { useFamilyCenter } from "../familyCenter";
import { useLurkingStore } from "../lurking";
import { beginAccountUpdate, getCurrentUser, useUserStore } from "../user";
import { api } from "./messages";

const verifiedTeen = 2, verifiedAdult = 3, inferredTeen = 5;
export const inferredAdult = 4;
const reactiveCheck = 64, notice = 512;

export function ageGroupControls(status: number | null | undefined, gates: number, statusLayout: boolean) {
  const teen = status === verifiedTeen || status === inferredTeen;
  const adult = status === verifiedAdult || status === inferredAdult;
  const group = teen ? "teen" : adult ? "adult" : "unconfirmed";
  const action = adult ? status === inferredAdult && (gates & reactiveCheck) !== 0 ? "edit" : "info"
    : teen && statusLayout ? "info" : "verify";
  const showNotice = (gates & notice) !== 0 && status != null && status !== verifiedTeen && status !== verifiedAdult;
  return { group, action, showNotice } as const;
}

export async function refreshAgeVerificationAccount(): Promise<void> {
  const before = getCurrentUser(), { authSession } = useUserStore.getState(), { epoch } = useFamilyCenter.getState();
  const filter = beginAccountUpdate();
  const user = filter(await api<CurrentUser>("GET", "/users/@me"));
  const current = getCurrentUser();
  if (!before || current?.id !== before.id || useUserStore.getState().authSession !== authSession || useFamilyCenter.getState().epoch !== epoch) {
    throw new DOMException("The Discord session changed", "AbortError");
  }
  if (user.id !== current.id) throw new Error("Discord returned a different account.");
  const update: Partial<CurrentUser> = { id: current.id };
  if (user.restricted_schedule !== undefined) update.restricted_schedule = user.restricted_schedule;
  if (Array.isArray(user.linked_users)) update.linked_users = user.linked_users;
  const superseded = current.age_verification_status !== before.age_verification_status;
  const status = user.age_verification_status;
  const confirmed = status === 1 || status === verifiedTeen || status === verifiedAdult || status === inferredAdult || status === inferredTeen;
  if (!superseded && confirmed) {
    update.age_verification_status = status;
    const access = user.nsfw_allowed;
    if (current.nsfw_allowed === before.nsfw_allowed && (access === null || typeof access === "boolean")) update.nsfw_allowed = access;
  }
  if (update.age_verification_status !== undefined || update.restricted_schedule !== undefined || update.linked_users !== undefined) emit("USER_UPDATE", update);
  if (!superseded && !confirmed) throw new Error("Discord did not confirm the age group.");
}

export async function refreshAgeVerificationResult(browserStart?: number | null): Promise<boolean> {
  await refreshAgeVerificationAccount();
  if (browserStart === undefined) return true;
  const status = getCurrentUser()?.age_verification_status;
  return status !== browserStart && (status === verifiedAdult || status === verifiedTeen);
}

export function watchGuardianAge(pending: (waiting: boolean) => void, verified: () => void, failed: () => void) {
  const { currentUserId, authSession } = useUserStore.getState(), epoch = useFamilyCenter.getState().epoch;
  let previous = getCurrentUser()?.age_verification_status;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  function close() {
    closed = true;
    offUser();
    offFamily();
    offDispatch();
    clearTimeout(timeout);
  }
  function finish(next: () => void) {
    close();
    next();
  }
  function start() {
    if (closed || timeout !== undefined) return;
    timeout = setTimeout(() => finish(failed), 5 * 60_000);
    pending(true);
  }
  function cancel() {
    if (closed || timeout === undefined) return;
    clearTimeout(timeout);
    timeout = undefined;
    pending(false);
  }
  function check(status: number | null | undefined) {
    if (status === verifiedAdult || status === inferredAdult || status === verifiedTeen || status === inferredTeen) finish(verified);
    else if (status === 1) finish(failed);
    else start();
  }
  const offFamily = useFamilyCenter.subscribe((state) => { if (state.epoch !== epoch) close(); });
  const offUser = useUserStore.subscribe((state) => {
    if (currentUserId !== state.currentUserId || authSession !== state.authSession) return close();
    const status = getCurrentUser()?.age_verification_status;
    const before = previous;
    previous = status;
    if (status === before || timeout === undefined && (before == null || status == null || status === 1)) return;
    check(status);
  });
  const offDispatch = onDispatch(({ t, d }) => {
    if (timeout === undefined || t !== "USER_UPDATE") return;
    const user = d as CurrentUser;
    if (user.id === currentUserId && user.age_verification_status != null) check(user.age_verification_status);
  });
  return {
    start, cancel, close,
    async complete(browserStart?: number | null) {
      if (closed || !await refreshAgeVerificationResult(browserStart)) return false;
      if (!closed) check(getCurrentUser()?.age_verification_status);
      return true;
    },
  };
}

export function assignedAgeReset() {
  const { currentUserId: id, authSession } = useUserStore.getState();
  const { generation } = useLurkingStore.getState();
  let accepted = false, busy = false;
  function assertSession() {
    const user = useUserStore.getState(), gateway = useLurkingStore.getState();
    if (!id || !authSession || user.currentUserId !== id || user.authSession !== authSession ||
      !gateway.connected || gateway.generation !== generation) throw new DOMException("The Discord session changed", "AbortError");
  }
  function assertEligible() {
    assertSession();
    if (getCurrentUser()?.age_verification_status !== inferredAdult || !(useDataRestrictions.getState().ageGates & reactiveCheck)) {
      throw new DOMException("The assigned age group changed", "AbortError");
    }
  }
  assertEligible();
  return {
    get accepted() { return accepted; },
    async confirm() {
      if (busy) throw new DOMException("A request is in progress", "InvalidStateError");
      busy = true;
      try {
        if (!accepted) {
          await api("POST", "/users/@me/age-verification/reset", undefined, undefined, undefined, undefined, assertEligible);
          accepted = true;
        }
        assertSession();
        if (getCurrentUser()?.age_verification_status !== inferredAdult) return;
        await refreshAgeVerificationAccount();
        assertSession();
        if (getCurrentUser()?.age_verification_status === inferredAdult) throw new Error("Discord did not confirm removal.");
      } finally { busy = false; }
    },
  };
}
