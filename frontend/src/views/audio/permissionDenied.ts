import { Browser } from "@wailsio/runtime";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { isLinux } from "@/platform/phone";
import { openAlert } from "@/views/menus/alert";

const settings = "x-apple.systempreferences:com.apple.preference.security?Privacy_";
let lastShown = -Infinity;

export function showPermissionDenied(kind: "audio" | "video") {
  if (performance.now() - lastShown < 1000) return;
  lastShown = performance.now();
  const camera = kind === "video";
  if (isLinux) return showToast(t(camera ? "68G7fD" : "xisTfe"), { kind: "error" });
  openAlert({ title: t("u1Gxpu"), body: `${t(camera ? "68G7fD" : "xisTfe")}. ${t("5Jvu1R")}`, cancelText: t("ETE/oC"), confirmText: t("XgZk+u"),
    onConfirm: () => {
      void Browser.OpenURL(settings + (camera ? "Camera" : "Microphone")).catch((error: unknown) => showToast(String(error), { kind: "error" }));
    } });
}
