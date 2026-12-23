export interface AgeNoticePolicy {
  status?: number | null;
  nsfwAllowed?: boolean | null;
  teenDefaults: number;
  ageGates: number;
  managed: boolean;
  rollout: boolean;
}
export type AgeNoticeKind = "unconfirmed" | "teen" | "requests" | "teenRequests" | "reactive" | "defaults" | "legacyTeen";

const unverified = 1, pending = 99999, reactiveCheck = 64, profileFriendsOnly = 64;
const verified = ({ status }: AgeNoticePolicy) => status !== unverified && status !== pending;
const teen = ({ status }: AgeNoticePolicy) => status === 2 || status === 5;

export function profileVisibilityLocked(policy: Pick<AgeNoticePolicy, "status" | "teenDefaults">) {
  return (policy.teenDefaults & profileFriendsOnly) !== 0 && policy.status !== 3 && policy.status !== 4;
}

export function profileAgeNotice(policy: AgeNoticePolicy): AgeNoticeKind | undefined {
  if (profileVisibilityLocked(policy)) return teen(policy) ? "teen" : "unconfirmed";
}

function rolloutNotice(policy: AgeNoticePolicy) {
  if (policy.managed || !policy.rollout) return;
  if (policy.ageGates !== 0 && !verified(policy)) return "unconfirmed";
  if (policy.nsfwAllowed === false) return "teen";
}

export function contentAgeNotice(policy: AgeNoticePolicy): AgeNoticeKind | undefined {
  const notice = rolloutNotice(policy);
  if (notice) return notice;
  if (reactiveAgeNotice(policy)) return "reactive";
  if (!verified(policy) && policy.teenDefaults) return "defaults";
  if (policy.nsfwAllowed === false) return "legacyTeen";
}

export function messageAgeNotice(policy: AgeNoticePolicy): AgeNoticeKind | undefined {
  const notice = rolloutNotice(policy);
  return notice === "unconfirmed" ? "requests" : notice === "teen" ? "teenRequests" : undefined;
}

export function reactiveAgeNotice(policy: AgeNoticePolicy): AgeNoticeKind | undefined {
  return !verified(policy) && (policy.ageGates & reactiveCheck) !== 0 ? "reactive" : undefined;
}
