import { libraryAction } from "@/discord/library";
import { appDestination, type Destination } from "@/markdown/links";
import { AppService, NativeEvents } from "@/platform/native";
import { on } from "@/stores/dispatcher";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { testModeRoot } from "./testMode";
import { projectRoute } from "./projectLinks";

let generation = 0;
on(["READY", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE", "LOGOUT"], () => { generation++; });

export function startDesktopLinks() {
  const account = getCurrentUserId();
  let active = true;
  let reading = false;
  let pending = false;
  const offUser = useUserStore.subscribe(({ currentUserId }) => {
    if (currentUserId !== account) active = false;
  });

  async function drain() {
    if (!active || !account || account !== getCurrentUserId()) return;
    if (reading) {
      pending = true;
      return;
    }
    reading = true;
    do {
      pending = false;
      const started = generation;
      try {
        const path = await AppService.takeDesktopLink(account);
        if (!active || !path) continue;
        if (path === "/login/one-time") {
          const { showToast } = await import("@/extensions/registry");
          showToast("Log out before you open a login link.", { kind: "error" });
          continue;
        }
        const target: Destination | undefined = path === "/activate" ? { kind: "device" } : appDestination(path);
        if (!target) continue;
        const { openDestination } = await import("@/markdown/openContentLink");
        const sensitive = target.kind === "page" && (target.path.startsWith(testModeRoot) || libraryAction(target.path) || projectRoute(target.path)) ||
          target.kind === "channel" && (target.frameHash || target.summaryId || target.conversationId) || target.kind === "guildDialog" || target.kind === "guildPage";
        const shortcut = path.startsWith("/feature/") || path.startsWith("/member-verification");
        if ((sensitive || shortcut) && (pending || started !== generation)) continue;
        if (active) await openDestination(target, account);
      } catch (error) {
        if (active) console.error("[router] desktop navigation failed", error);
      }
    } while (active && pending && account === getCurrentUserId());
    reading = false;
  }

  const unsubscribe = NativeEvents.onDesktopLink(drain);
  void drain();
  return () => {
    active = false;
    offUser();
    unsubscribe();
  };
}
