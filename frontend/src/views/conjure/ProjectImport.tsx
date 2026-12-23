import { ConfirmModal } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { openModal } from "@/views/menus/shared";
import { canCreateProject, openDiscordProject } from "./projects";

export function openProjectImport(guildId?: string) {
  if (!canCreateProject(guildId)) return;
  const session = privatePanelSession(() => canCreateProject(guildId));
  async function confirm() {
    try {
      session.assertCurrent();
      await openDiscordProject(undefined, guildId);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("CONJURE_OPEN_FAILED"), { kind: "error" });
    }
  }
  openModal(close => <ConfirmModal title={t("tx8Azx")} confirmText={t("8L5bZG")} onConfirm={confirm} onClose={close}>
    {t("CONJURE_IMPORT")}
  </ConfirmModal>);
}
