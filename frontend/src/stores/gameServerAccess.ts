import { murmurhash3 } from "@/utils/murmurhash";
import { getUserExperimentBucket, useExperimentBucket } from "./experiments";

const experiment = "2026-06-game-server-hosting-in-shop";
const hash = murmurhash3(experiment);
const assigned = (bucket: number) => bucket === 1 || bucket === 2;

export function hostingEnabled() { return assigned(getUserExperimentBucket(hash)); }
export function useHostingEnabled() { return assigned(useExperimentBucket(experiment)); }

const payments = "2026-10-gsh-change-payment-method";
const paymentsHash = murmurhash3(payments);
export function hostingPaymentsEnabled() { return getUserExperimentBucket(paymentsHash) === 1; }
export function useHostingPaymentsEnabled() { return useExperimentBucket(payments) === 1; }
