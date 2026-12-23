import { useExperimentBucket } from "@/stores/experiments";

export function usePickerRedesign() {
  const bucket = useExperimentBucket("2026-11-reaction-menu-redesign");
  return { enabled: bucket === 1 || bucket === 2, unifiedSearch: bucket === 1 };
}
