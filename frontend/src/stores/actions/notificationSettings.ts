import { emit } from "../dispatcher";
import { AccountFlags, useUserGuildSettingsStore } from "../userGuildSettings";
import { privatePanelSession } from "./privatePanelSession";

export async function setNewNotifications(enabled: boolean) {
  const session = privatePanelSession(() => true);
  const { accountFlags } = useUserGuildSettingsStore.getState();
  const flags = enabled ? accountFlags | AccountFlags.USE_NEW_NOTIFICATIONS : accountFlags & ~AccountFlags.USE_NEW_NOTIFICATIONS;
  await session.request("PATCH", "/users/@me/notification-settings", { flags });
  session.assertCurrent();
  emit("NOTIFICATION_SETTINGS_UPDATE", { flags });
}
