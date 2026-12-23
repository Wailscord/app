import { create } from "zustand";
import type { BootInfo, UpdateStatus } from "@/platform/types";
import { isAndroid } from "@/platform/phone";
import { recordStreamTools } from "./streamerMode";

interface Runtime {
  boot: BootInfo | null;
  update: UpdateStatus | null;
  accepted: string;
  dismissed: string;
}

export const useSettingsRuntime = create<Runtime>(() => ({ boot: null, update: null, accepted: "", dismissed: "" }));

export function needsReleaseWarning(status: UpdateStatus): boolean {
  return status.level !== "none" || Boolean(status.errors?.length);
}

export function requiredUpdateMessage(status: UpdateStatus): string {
  const desktop = status.hostRequired && (status.hostOutdated || status.hostRepacked || status.nativeOutdated || status.modulesOutdated);
  const web = status.webRequired && status.webOutdated;
  if (desktop && isAndroid) return "Discord requires a newer Android app.";
  if (desktop && web) return "Discord requires desktop and web updates.";
  if (desktop) return "Discord requires a desktop update.";
  return web ? "Discord requires a web update." : "";
}

function compareChecks(a: string, b: string): number {
  const ms = Date.parse(a) - Date.parse(b);
  if (ms !== 0 || a === b) return ms;
  const fraction = (s: string) => Number((/\.(\d+)/.exec(s)?.[1] ?? "").padEnd(9, "0"));
  return fraction(a) - fraction(b);
}

export function recordRelease(update: UpdateStatus): void {
  const prior = useSettingsRuntime.getState().update;
  if (prior && compareChecks(prior.checkedAt, update.checkedAt) >= 0) return;
  const unchanged = prior?.releaseSince === update.releaseSince;
  useSettingsRuntime.setState(unchanged ? { update } : { update, accepted: "", dismissed: "" });
}

export function pendingWarning(): boolean {
  const { update, accepted } = useSettingsRuntime.getState();
  return update != null && needsReleaseWarning(update) && update.releaseSince !== accepted;
}

export function recordBoot(boot: BootInfo) {
  recordStreamTools(boot.streamTools);
  const { update, stage } = boot;
  if (update) recordRelease(update);
  const accepted = update && stage !== "update-gate" && needsReleaseWarning(update) ? update.releaseSince : "";
  useSettingsRuntime.setState({ boot, accepted, dismissed: accepted });
  return pendingWarning() ? "update-gate" : stage;
}
