import { create } from "zustand";
import { readJSON, writeJSON } from "@/stores/core";
import { isDeveloperMode } from "@/stores/userSettings";

const key = "DeveloperOptionsStore";
interface Options { isStreamInfoOverlayEnabled?: boolean }
const options = () => readJSON<Options>(key, {});

export const useStreamInfo = create(() => ({ enabled: options().isStreamInfoOverlayEnabled === true }));

export function setStreamInfo(enabled: boolean) {
  if (!isDeveloperMode()) return;
  writeJSON(key, { ...options(), isStreamInfoOverlayEnabled: enabled });
  useStreamInfo.setState({ enabled });
}
