import type { CurrentUser, Message } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { ageVerificationNotification } from "@/views/chat/accessories/ageVerificationNotification";
import { on } from "../dispatcher";
import { getUserExperimentBucket } from "../experiments";
import { useFamilyCenter } from "../familyCenter";
import { useLurkingStore } from "../lurking";
import { getCurrentUser, useUserStore } from "../user";
import { verificationWebviewURL } from "./ageVerificationProvider";
import { privatePanelSession } from "./privatePanelSession";

export const manualAgeReviewExperiment = "2026-07-manual-age-assurance-fallback";
const experiment = murmurhash3(manualAgeReviewExperiment);
const cacheLifetime = 60_000;

export type ManualAgeReview =
  | { kind: "submitted" }
  | { kind: "teen"; passed: boolean; ageRange: string }
  | { kind: "webview"; url: string };

interface ReviewResponse {
  status?: string;
  decided_passed?: boolean;
  teen_age_range?: string | null;
  verification_webview_url?: string;
}

function readReview(body: ReviewResponse | null): ManualAgeReview {
  if (body?.status === "submitted") return { kind: "submitted" };
  if (body?.status === "decided_teen") {
    const ageRange = body.teen_age_range ?? "13-17";
    if (typeof ageRange !== "string") throw new Error("Invalid manual review age range");
    return { kind: "teen", passed: body.decided_passed === true, ageRange };
  }
  return { kind: "webview", url: verificationWebviewURL(body?.verification_webview_url) };
}

interface ReviewSession {
  account: string;
  auth: { hash: string };
  status: CurrentUser["age_verification_status"];
  epoch: number;
  generation: number;
  result?: WeakRef<ManualAgeReview>;
  cache?: { review: ManualAgeReview; expiresAt: number; timer: ReturnType<typeof setTimeout> };
}
let active: ReviewSession | undefined;

function current(session: ReviewSession) {
  const user = useUserStore.getState(), gateway = useLurkingStore.getState();
  return active === session && user.currentUserId === session.account && user.authSession === session.auth &&
    gateway.connected && gateway.generation === session.generation && useFamilyCenter.getState().epoch === session.epoch &&
    getCurrentUser()?.age_verification_status === session.status && getUserExperimentBucket(experiment) === 1;
}

export function isManualAgeReviewCurrent(review: ManualAgeReview): boolean {
  return active != null && active.result?.deref() === review && current(active);
}

function invalidate() {
  clearTimeout(active?.cache?.timer);
  active = undefined;
}

on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], invalidate);
useFamilyCenter.subscribe(({ epoch }) => { if (active && active.epoch !== epoch) invalidate(); });
on<{ userId: string }>("USER_CHANGE", ({ userId }) => {
  if (active?.account === userId && getCurrentUser()?.age_verification_status !== active.status) invalidate();
});
on<Message>("MESSAGE_CREATE", (message) => {
  if (active && ageVerificationNotification(message)?.contentType === "manual_review_submitted") invalidate();
});

export async function requestManualAgeReview(): Promise<ManualAgeReview | null> {
  const { currentUserId: account, authSession: auth } = useUserStore.getState();
  const { connected, generation } = useLurkingStore.getState();
  if (!account || !auth || !connected || getUserExperimentBucket(experiment) !== 1) return null;
  if (active && current(active)) {
    if (!active.result) return null;
    if (active.cache && Date.now() < active.cache.expiresAt) return active.cache.review;
  }
  invalidate();
  const session: ReviewSession = {
    account, auth, generation, epoch: useFamilyCenter.getState().epoch, status: getCurrentUser()?.age_verification_status,
  };
  active = session;
  try {
    const panel = privatePanelSession(() => current(session));
    const body = await panel.request<ReviewResponse | null>("POST", "/age-verification/manual-review");
    if (!current(session)) return null;
    const review = Object.freeze(readReview(body));
    session.result = new WeakRef(review);
    session.cache = {
      review, expiresAt: Date.now() + cacheLifetime,
      timer: setTimeout(() => { session.cache = undefined; }, cacheLifetime),
    };
    return review;
  } catch (error) {
    if (!current(session)) return null;
    invalidate();
    throw error;
  }
}
