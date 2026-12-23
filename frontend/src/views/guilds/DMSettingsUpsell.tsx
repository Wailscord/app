import { useEffect } from "react";
import { Button, Modal, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { useGuild } from "@/stores";
import { api } from "@/stores/actions/messages";
import { setServerPermission } from "@/stores/actions/privacy";
import { useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { ServerIcon } from "@/views/settings/ServerIcon";
import "./dmSettingsUpsell.css";

function DMSettingsUpsell({ guildId, owner, onClose }: { guildId: string; owner: object | null; onClose(): void }) {
  const guild = useGuild(guildId);
  const current = useUserStore((s) => s.authSession === owner);
  const available = current && !!guild;
  useEffect(() => { if (!available) onClose(); }, [available, onClose]);
  useEffect(() => {
    api("POST", `/users/@me/guilds/${guildId}/member/ack-dm-upsell-settings`)
      .catch((error: unknown) => console.error("[dmSettings] acknowledge failed", error));
  }, [guildId]);
  if (!available) return null;
  function turnOff() {
    onClose();
    setServerPermission(guildId, "messages", false).then(() => showToast(t("rlYD1W"), { kind: "success" }),
      (error: unknown) => showToast(error instanceof Error ? error.message : t("fEptJP"), { kind: "error" }));
  }
  return <Modal size="small" title={t("w2BvnL")} subtitle={tx("Depjkv", { guild_name: guild.name })} onClose={onClose} footer={<>
    <Button variant="secondary" onClick={onClose}>{t("PsWbcp")}</Button>
    <Button onClick={turnOff}>{t("TD7iUx")}</Button>
  </>}>
    <Text variant="body-md/medium" color="text-muted">{t("KPB2iw")}</Text>
    <div className="dmUpsellServer"><ServerIcon id={guild.id} size={32} /><Text variant="body-md/semibold">{guild.name}</Text></div>
  </Modal>;
}

export function openDMSettingsUpsell(guildId: string) {
  const owner = useUserStore.getState().authSession;
  openModal((close) => <DMSettingsUpsell guildId={guildId} owner={owner} onClose={close} />);
}
