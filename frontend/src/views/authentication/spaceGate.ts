import type { MessageKey } from "@/i18n";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { getUserExperimentBucket, useExperimentBucket } from "@/stores/experiments";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";

export interface SpaceGatePolicy {
  status?: number | null;
  nsfwAllowed?: boolean | null;
  ageGates: number;
  rollout: boolean;
}

export type AgeGateSource = "server" | "channel" | "join";

export interface SpaceGateCopy {
  title: MessageKey;
  description: MessageKey;
  agreement?: MessageKey;
  disagreement: MessageKey;
  verify: boolean;
  emphasizeBack: boolean;
}

const unverified = 1, pending = 99999, ageGatedSpaces = 1;
const adult = (status: number | null | undefined) => status === 3 || status === 4;

export function spacesGated({ status, ageGates }: Pick<SpaceGatePolicy, "status" | "ageGates">) {
  return (ageGates & ageGatedSpaces) !== 0 && !adult(status);
}

const rolloutCopy = {
  server: { adult: "fp3xf5", teen: "dqC1w2", unverified: "qiLic6" },
  channel: { adult: "iK0n30", teen: "ezJA0R", unverified: "h4HbnI" },
} as const;
const currentCopy = {
  server: { title: "xi46lg", adult: "ZtuRts", teen: "8tk6bB", unverified: "V6Gmu9", refusedTitle: "H0SG/g", refused: "6++3cX" },
  channel: { title: "ZmwvDc", adult: "E4Cd5I", teen: "XQZvwn", unverified: "5rygLk", refusedTitle: "NEabBa", refused: "2kHZes" },
} as const;

function verifyCopy(policy: SpaceGatePolicy, space: "server" | "channel", rollout: boolean, dismiss: MessageKey): SpaceGateCopy {
  const { title, ...descriptions } = currentCopy[space];
  const teen = policy.status !== unverified && policy.status !== pending;
  const kind = teen ? "teen" : "unverified";
  return {
    title, description: (rollout ? rolloutCopy[space] : descriptions)[kind], agreement: teen && !rollout ? "Zt4Mf4" : "FDSSia",
    disagreement: rollout ? "/g10LC" : dismiss, verify: true, emphasizeBack: teen && rollout,
  };
}

function refusedCopy(space: "server" | "channel"): SpaceGateCopy {
  const { refusedTitle: title, refused: description } = currentCopy[space];
  return { title, description, disagreement: "/g10LC", verify: false, emphasizeBack: false };
}

export function spaceGateCopy(policy: SpaceGatePolicy, space: "server" | "channel"): SpaceGateCopy {
  const rollout = policy.rollout && (policy.ageGates & ageGatedSpaces) !== 0;
  if (spacesGated(policy)) return verifyCopy(policy, space, rollout, "/g10LC");
  if (policy.nsfwAllowed === false) return refusedCopy(space);
  return {
    title: currentCopy[space].title, description: (rollout ? rolloutCopy : currentCopy)[space].adult,
    agreement: "wVq7uo", disagreement: "/g10LC", verify: false, emphasizeBack: false,
  };
}

export function ageDialogCopy(policy: SpaceGatePolicy, source: AgeGateSource): SpaceGateCopy | undefined {
  if (!spacesGated(policy)) return source !== "join" && policy.nsfwAllowed === false ? refusedCopy(source) : undefined;
  if (source !== "join") return verifyCopy(policy, source, source === "server" && policy.rollout, "f3Pet9");
  const teen = policy.status !== unverified && policy.status !== pending;
  return {
    title: "u/xsK9", description: teen ? "SAoMVJ" : "SxY4IW", agreement: teen ? "Zt4Mf4" : "FDSSia",
    disagreement: "f3Pet9", verify: true, emphasizeBack: false,
  };
}

export function useSpaceGatePolicy(): SpaceGatePolicy {
  const user = useCurrentUser();
  const ageGates = useDataRestrictions((state) => state.ageGates);
  const rollout = useExperimentBucket("2026-08-tiny-bronco") === 1;
  return { status: user?.age_verification_status, nsfwAllowed: user?.nsfw_allowed, ageGates, rollout };
}

export function spaceGatePolicy(): SpaceGatePolicy {
  const user = getCurrentUser();
  return {
    status: user?.age_verification_status, nsfwAllowed: user?.nsfw_allowed, ageGates: useDataRestrictions.getState().ageGates,
    rollout: getUserExperimentBucket(murmurhash3("2026-08-tiny-bronco")) === 1,
  };
}
