export type SensitiveMediaKind = "explicit" | "gore";
export type SensitiveMediaScope = "friends" | "others" | "servers";
export type SensitiveMediaValues = Record<SensitiveMediaScope, number>;

export interface SensitiveMediaPolicy {
  nsfwAllowed?: boolean | null;
  ageVerificationStatus?: number | null;
  teenDefaults: number;
  ageGates: number;
  managed: boolean;
}

export const sensitiveMediaScopes = ["friends", "others", "servers"] as const;
const redactions: Record<string, number> = { UNSET_EXPLICIT_CONTENT_REDACTION: 0, SHOW: 1, BLUR: 2, BLOCK: 3 };
const fields = {
  explicit: { friends: "explicitContentFriendDm", others: "explicitContentNonFriendDm", servers: "explicitContentGuilds" },
  gore: { friends: "goreContentFriendDm", others: "goreContentNonFriendDm", servers: "goreContentGuilds" },
} as const;

export function sensitiveMediaVerifiedAdult(policy: SensitiveMediaPolicy): boolean {
  return policy.ageVerificationStatus === 3 || policy.ageVerificationStatus === 4;
}

export function sensitiveMediaNeedsVerification(policy: SensitiveMediaPolicy, value: number): boolean {
  return value === 1 && (policy.ageGates & 2) !== 0 && !sensitiveMediaVerifiedAdult(policy);
}

const dmChoices: readonly number[] = [1, 2, 3];
const teenDmChoices: readonly number[] = [2, 3];
const serverChoices: readonly number[] = [1, 2];
const teenServerChoices: readonly number[] = [2];

export function sensitiveMediaOptions(policy: SensitiveMediaPolicy, scope: SensitiveMediaScope): readonly number[] {
  if (scope === "servers") return policy.nsfwAllowed === false ? teenServerChoices : serverChoices;
  return policy.nsfwAllowed === false ? teenDmChoices : dmChoices;
}

export function sensitiveMediaDisabled(policy: SensitiveMediaPolicy, scope: SensitiveMediaScope): boolean {
  return policy.managed || scope === "servers" && policy.nsfwAllowed === false;
}

export function sensitiveMediaValues(kind: SensitiveMediaKind, settings: Record<string, unknown> | undefined, legacyFilter: unknown, policy: SensitiveMediaPolicy): SensitiveMediaValues {
  const regional = (policy.teenDefaults & 1) !== 0 && !sensitiveMediaVerifiedAdult(policy);
  const legacy = typeof legacyFilter === "number" ? legacyFilter : 1;
  const value = (scope: SensitiveMediaScope): number => {
    const raw = settings?.[fields[kind][scope]];
    const current = typeof raw === "string" ? redactions[raw] : raw;
    if (typeof current === "number" && current !== 0) return current;
    if (regional) return scope === "others" ? 3 : 2;
    if (kind === "gore") return scope === "others" ? 3 : policy.nsfwAllowed === false ? 2 : 1;
    if (scope === "servers") return policy.nsfwAllowed === false ? 2 : 1;
    if (legacy === 2 || scope === "others" && legacy === 1) return 3;
    return policy.nsfwAllowed === false ? 2 : 1;
  };
  return { friends: value("friends"), others: value("others"), servers: value("servers") };
}

export function sensitiveMediaPatch(kind: SensitiveMediaKind, values: SensitiveMediaValues, scope: SensitiveMediaScope, value: number) {
  return { textAndImages: { [kind === "explicit" ? "explicitContentSettings" : "goreContentSettings"]: {
    [fields[kind].friends]: scope === "friends" ? value : values.friends,
    [fields[kind].others]: scope === "others" ? value : values.others,
    [fields[kind].servers]: scope === "servers" ? value : values.servers,
  } } };
}
