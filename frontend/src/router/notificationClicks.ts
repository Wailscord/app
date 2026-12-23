import { AppService, NativeEvents } from "@/platform/native";
import { getCurrentUserId } from "@/stores/user";
import { openNotification } from "./index";

export function startNotificationClicks() {
  const account = getCurrentUserId();
  async function take() {
    if (!account || account !== getCurrentUserId()) return;
    const target = await AppService.takeNotification(account);
    if (target) openNotification(target);
  }
  const report = () => { take().catch((err: unknown) => console.error("[router] opening a notification failed", err)); };
  const off = NativeEvents.onNavigate(report);
  report();
  return off;
}
