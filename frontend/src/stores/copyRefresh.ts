import { getLocale, type MessageKey } from "@/i18n";
import { murmurhash3 } from "@/utils/murmurhash";
import { getUserExperimentBucket } from "./experiments";

const experiment = murmurhash3("2026-11-copy-refresh-v2");

export function refreshed(current: MessageKey, next: MessageKey): MessageKey {
  if (getLocale() !== "en-US") return current;
  const bucket = getUserExperimentBucket(experiment);
  return bucket === 3 || bucket === 4 ? next : current;
}
