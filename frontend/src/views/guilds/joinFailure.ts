import { t } from "@/i18n";
import { DiscordAPIError } from "@/stores/actions/messages";
import { underageForServer } from "@/stores/inviteErrors";
import { getCurrentUser } from "@/stores/user";
import { openAgeGate } from "@/views/authentication/AgeGate";
import { openAlert } from "@/views/menus/alert";

export function showJoinFailure(error: unknown): boolean {
  if (underageForServer(error)) {
    openAgeGate("join");
    return true;
  }
  const code = error instanceof DiscordAPIError ? error.code : undefined;
  if (code === 30001) openAlert({ title: t("cTaRxF"), body: t("VSd+Aj", { quantity: getCurrentUser()?.premium_type === 2 ? 200 : 100 }) });
  else if (code === 30019) openAlert({ title: t("ZZlox4"), body: t("ZUEGFn") });
  else return false;
  return true;
}
