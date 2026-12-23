import { hidePersonalInformation, useStreamerMode as useStore } from "@/views/settings/streamerMode";

export function useStreamerMode(): { enabled: boolean; hidePersonalInformation: boolean } {
  const enabled = useStore((s) => s.enabled);
  return { enabled, hidePersonalInformation: useStore(hidePersonalInformation) };
}
