import { updateUserSettings } from "@/stores/actions/misc";
import { isBlocked, isIgnored } from "@/stores/relationship";
import { setting } from "@/stores/userSettings";
import { settingError } from "@/views/settings/prefs";

export type ProfileRestriction = "blocked" | "ignored" | null;

export const skipIgnored = () => setting("safetySettings", "ignoreProfileSpeedbumpDisabled") === true;
export const profileRestriction = (id: string): ProfileRestriction => isBlocked(id) ? "blocked" : isIgnored(id) ? "ignored" : null;

export function rememberIgnoredProfiles() {
  void updateUserSettings({ safetySettings: { ignoreProfileSpeedbumpDisabled: true } }).catch(settingError);
}
