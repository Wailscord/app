import { useState } from "react";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { grantLacksStats } from "@/stores/applicationAuthorization";
import { useGameApplicationCommands } from "@/stores/gameApplications";

export function useAccountLink(applicationId: string) {
  const commands = useGameApplicationCommands(applicationId);
  const [busy, setBusy] = useState(false);
  const linkable = commands.canStartAuthorization && !commands.hasAlreadyLinked;
  const relinkable = commands.canStartAuthorization && grantLacksStats(applicationId);
  async function connect() {
    if (busy || !linkable && !relinkable) return;
    setBusy(true);
    try {
      if (await commands.startAuthorization() === "rpc") showToast(t("HJJDr+"));
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("+XstB0"), { kind: "error" });
    } finally { setBusy(false); }
  }
  return { linkable, relinkable, linked: commands.hasAlreadyLinked, busy, connect };
}
