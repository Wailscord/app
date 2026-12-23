import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { updateUserSettings } from "@/stores/actions/misc";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { on } from "@/stores/dispatcher";
import { getCurrentUser, getCurrentUserId, useUserStore } from "@/stores/user";
import { setting } from "@/stores/userSettings";
import { backgroundPatch, permitted, readBackground, sameChoice, type Background } from "./choices";

export const previewSetting = ["voiceAndVideo", "alwaysPreviewVideo"];
export const assetsPath = "/users/@me/video-filters/assets";

let staged: { value: Background } | undefined;
let active: { value: Background; change(value: Background): void } | undefined;
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => { staged = undefined; });

export function currentBackground() {
  const local = staged ?? active;
  return local ? local.value : readBackground(setting("voiceAndVideo"), getCurrentUserId() ?? "");
}

export function watchCamera(value: Background, signal: AbortSignal, change: (choice: Background) => void, stop: () => void) {
  const { currentUserId, authSession } = useUserStore.getState();
  const unwatch = useUserStore.subscribe(next => {
    if (next.currentUserId !== currentUserId || next.authSession !== authSession || !permitted(value, getCurrentUser())) stop();
  });
  const camera = active = { value, change };
  signal.addEventListener("abort", () => {
    if (active === camera) active = undefined;
    unwatch();
  }, { once: true });
}

export function applyBackground(value: Background, updateActive = true) {
  if (!permitted(value, getCurrentUser())) return;
  const edit = staged = { value };
  if (updateActive && active && !sameChoice(active.value, value)) active.change(value);
  return edit;
}

export async function saveBackground(edit: NonNullable<typeof staged>) {
  if (staged !== edit) return;
  const { value } = edit;
  const valid = () => permitted(value, getCurrentUser()) && staged === edit;
  try {
    const session = privatePanelSession(valid);
    await updateUserSettings(() => {
      session.assertCurrent();
      return backgroundPatch(value);
    });
    session.assertCurrent();
    if (value && typeof value === "object") {
      await session.request("POST", `${assetsPath}/${value.id}/last-used`);
    }
    if (staged === edit && sameChoice(readBackground(setting("voiceAndVideo"), session.account), value)) staged = undefined;
  } catch {
    if (valid()) showToast(t("ejrSLe"), { kind: "error" });
  }
}
