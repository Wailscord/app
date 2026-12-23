import { getUserExperimentBucket } from "@/stores/experiments";
import { murmurhash3 } from "@/utils/murmurhash";

const experiment = murmurhash3("2026-04-desktop-notification-center");

export function notificationPlacement() {
  switch (getUserExperimentBucket(experiment)) {
    case 1: return "title";
    case 2: return "rail";
    case 3: return "sidebar";
    default: return null;
  }
}
