import { useState } from "react";
import { Button, Field, FormSection, Modal, Switch, Text, useFieldIds } from "@/components/common";
import { t } from "@/i18n";
import { saveGuildSpaceSettings } from "@/stores/actions/guildSpace";
import { openModal } from "@/views/menus/shared";

export function GuildSpaceSettingsControl({ enabled, busy, onChange }: { enabled: boolean; busy: boolean; onChange: (enabled: boolean) => void }) {
  const ids = useFieldIds();
  return <section id="ENGAGEMENT_GUILD_SPACE"><FormSection title={t("04IVMq")}>
    <Field ids={ids} label={t("lgDNyX")} description={t("K1URjQ")} layout="horizontal" disabled={busy}>
      <Switch id={ids.controlId} aria-labelledby={ids.labelId} aria-describedby={ids.descriptionId} checked={enabled} disabled={busy} onChange={onChange} />
    </Field>
  </FormSection></section>;
}

export function openDisableGuildSpace(guildId: string) {
  openModal((close) => <DisableGuildSpace guildId={guildId} close={close} />);
}

function DisableGuildSpace({ guildId, close }: { guildId: string; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const disable = async () => {
    setBusy(true);
    setError("");
    try { await saveGuildSpaceSettings(guildId, { enabled: false }); close(); }
    catch (e) { setError(e instanceof Error ? e.message : t("F8FvUy")); }
    finally { setBusy(false); }
  };
  return <Modal title={t("uG3Bwy")} size="small" onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button variant="danger" submitting={busy} onClick={() => void disable()}>{t("R9GHya")}</Button>
  </>}>
    <Text>{t("HyZ4FE")}</Text>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </Modal>;
}
