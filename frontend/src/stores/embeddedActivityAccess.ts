import { murmurhash3 } from "@/utils/murmurhash";
import { getUserExperimentBucket } from "./experiments";

const shimV2 = murmurhash3("2026-10-embedded-app-shim-v2");

export function activityShimVersion(): "1" | "2" {
  return typeof MessageChannel === "function" && getUserExperimentBucket(shimV2) === 1 ? "2" : "1";
}

const contentFilter = murmurhash3("2026-06-content-classification-embedded-activity-filter");
export function isEmbeddedActivityContentFilterEnabled(): boolean {
  return getUserExperimentBucket(contentFilter) === 1;
}
