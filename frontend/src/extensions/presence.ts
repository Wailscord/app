import { NativeEvents, ExtensionService } from "@/platform/native";
import type { ExtensionContext } from "./api";

export const presence: Omit<ExtensionContext["presence"], "setActivity"> = {
  onIdleChange: (fn) => NativeEvents.onIdle(({ idle }) => fn(idle)),
  leaveIdle: () => {
    ExtensionService.endIdle().catch((error: unknown) => console.error("[extensions] leaving idle", error));
  },
};
