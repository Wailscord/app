import { useId, useLayoutEffect, useRef, useState } from "react";
import { Button, Modal, Text, TextInput } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { deleteServer } from "@/stores/actions/serverDelete";
import { useCurrentUser } from "@/stores/user";

export function DeleteServer({ guild, close }: { guild: Guild; close: () => void }) {
  const formId = useId();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [original] = useState(guild);
  const mfa = useCurrentUser()?.mfa_enabled === true;
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const renamed = original.name !== guild.name;
  async function submit() {
    if (saving || renamed) return;
    if (!mfa && name.toLowerCase() !== original.name.toLowerCase()) { setError(t("c2/DS/")); return; }
    setSaving(true);
    setError("");
    try {
      await deleteServer(original, mfa ? null : name, () => mounted.current);
    } catch {
      if (mounted.current) { setSaving(false); setError(t("iLdiqY")); }
    }
  }
  return <Modal title={t("us7mC1", { name: original.name })} subtitle={tx("Zuo+Vd", { name: original.name })} size="small"
    onClose={close} onClosing={() => saving ? false : undefined} footer={<>
      <Button variant="secondary" disabled={saving} onClick={close}>{t("ETE/oC")}</Button>
      <Button form={formId} type="submit" variant="danger" disabled={renamed} submitting={saving}>{t("l3hWP6")}</Button>
    </>}>
    <form id={formId} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {!mfa && <TextInput autoFocus autoComplete="off" label={t("abprOC")} value={name} disabled={saving || renamed}
        onChange={(value) => { setName(value); setError(""); }} />}
      {(error || renamed) && <Text role="alert" color="text-feedback-critical" variant="body-xs/normal">{renamed ? t("RW4lJz") : error}</Text>}
    </form>
  </Modal>;
}
