import { useEffect, useState } from "react";
import { Button, ConfirmModal, CopyButton, Heading, Spinner, Text, TextArea, TextInput } from "@/components/common";
import { t, tx } from "@/i18n";
import { CheckmarkSmallIcon, XSmallIcon } from "@/icons";
import { canManageTemplate, guildTemplate, type GuildTemplate, type TemplateChange } from "@/stores/actions/guildTemplates";
import { useAccess } from "@/stores/channelAccess";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { useServerSession } from "../ServerIconInput";
import { TemplatePreview } from "../TemplatePreview";

interface Props {
  guildId: string;
  closeSettings: () => void;
}

export function ServerTemplate({ guildId, closeSettings }: Props) {
  const allowed = useAccess(() => canManageTemplate(guildId));
  const me = useCurrentUser();
  return <div className="guildTemplateSettings">
    <Heading variant="heading-lg/semibold">{t("KUw7Ss")}</Heading>
    <Text variant="body-sm/normal">{tx("c0m8bK")}</Text>
    <div className="guildTemplateContents">
      <div>
        <Text variant="body-sm/semibold">{t("f8u+VO")}</Text>
        {[t("K2tn16"), t("om5gNq"), t("/VNqdD")].map((item) => <Text key={item} variant="body-sm/normal">
          <CheckmarkSmallIcon size="sm" color="var(--text-feedback-positive)" />{item}
        </Text>)}
      </div>
      <div>
        <Text variant="body-sm/semibold">{t("8zhJEr")}</Text>
        {[t("WOKI6t"), t("ddhDJH"), t("6Q/DHk")].map((item) => <Text key={item} variant="body-sm/normal">
          <XSmallIcon size="sm" color="var(--text-feedback-critical)" />{item}
        </Text>)}
      </div>
    </div>
    {allowed && me ? <TemplateEditor key={`${me.id}:${guildId}`} account={me.id} guildId={guildId} closeSettings={closeSettings} />
      : <Text color="text-muted" role="alert">{t("f0IPAG")}</Text>}
  </div>;
}

function TemplateEditor({ guildId, account, closeSettings }: Props & { account: string }) {
  const { active, sameSession } = useServerSession(closeSettings, account);
  const [template, setTemplate] = useState<GuildTemplate | null>();
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [dialog, setDialog] = useState<"delete" | "preview">();
  const hidden = useStreamerMode(hideInstantInvites);
  const reset = (record: GuildTemplate | null) => {
    setName(record?.name ?? "");
    setDescription(record?.description ?? "");
    setError("");
  };
  useEffect(() => {
    if (!active) return;
    let live = true;
    guildTemplate(guildId).then((record) => {
      if (live) { setTemplate(record); reset(record); }
    }).catch((e: unknown) => {
      if (live) setError(e instanceof Error ? e.message : t("4sILBU"));
    });
    return () => { live = false; };
  }, [guildId, retry, active]);
  if (!active) return null;
  async function apply(change: TemplateChange) {
    if (busy || !sameSession(useUserStore.getState())) return;
    setBusy(true);
    setError("");
    try {
      const record = await guildTemplate(guildId, change);
      setTemplate(record);
      if (change.action !== "sync") reset(record);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("4sILBU"));
    } finally { setBusy(false); }
  }
  const failure = error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{hidden ? t("4sILBU") : error}</Text>;
  if (template === undefined) return error ? <div className="guildSettingsRow">{failure}
    <Button size="small" variant="secondary" onClick={() => { setError(""); setRetry(retry + 1); }}>{t("w3ND8L")}</Button>
  </div> : <Spinner type="spinningCircle" />;
  const changed = template && (name.trim() !== template.name || description.trim() !== (template.description ?? ""));
  const invalid = name.trim().length < 2;
  const link = template ? `https://discord.new/${template.code}` : "";
  return <form className="guildTemplateForm" onSubmit={(event) => {
    event.preventDefault();
    if (invalid || (template && !changed)) return;
    void apply(template ? { action: "edit", code: template.code, name, description } : { action: "create", name, description });
  }}>
    <TextInput required label={t("z1a9R1")} value={name} onChange={setName} placeholder={t("bMlpvk")} maxLength={100}
      disabled={busy} error={invalid && name.length ? t("IHAlh1") : undefined} />
    <TextArea label={t("GxirWa")} value={description} onChange={setDescription} placeholder={t("n1FBXh")} maxLength={120} disabled={busy} />
    {failure}
    {(!template || changed) && <div className="guildTemplateActions">
      {template && <Button variant="secondary" disabled={busy} onClick={() => reset(template)}>{t("Rtib2H")}</Button>}
      <Button type="submit" disabled={busy || invalid} submitting={busy}>{t(template ? "XYBEaV" : "Wxdi8A")}</Button>
    </div>}
    {template && <>
      <TextInput label={t("zGGcLw")} value={hidden ? t("FDIKss") : link} readOnly onFocus={(event) => event.target.select()}
        trailing={<CopyButton text={link} variant="brand" label={t("Mdk9+A")} />} />
      {template.is_dirty && <Text color="text-feedback-warning" variant="body-sm/normal">{t("aWsjtD")}</Text>}
      <div className="guildTemplateActions">
        {template.is_dirty && <Button disabled={busy} onClick={() => void apply({ action: "sync", code: template.code })}>{t("Nw+0Y/")}</Button>}
        <Button variant="critical-secondary" disabled={busy} onClick={() => setDialog("delete")}>{t("cN/RFD")}</Button>
        <Button variant="secondary" disabled={busy} onClick={() => setDialog("preview")}>{t("YI3iV6")}</Button>
      </div>
      {template.is_dirty && <Text variant="body-sm/normal" color="text-muted">{t("v0AVum", { timestamp: new Date(template.updated_at) })}</Text>}
      {dialog === "delete" && <ConfirmModal title={t("cN/RFD")} variant="danger" confirmText={t("cN/RFD")} cancelText={t("ETE/oC")}
        onConfirm={() => apply({ action: "delete", code: template.code })} onClose={() => setDialog(undefined)}>{t("apCQv/")}</ConfirmModal>}
      {dialog === "preview" && <TemplatePreview code={template.code} saved={template} account={account} close={() => setDialog(undefined)} onCreated={closeSettings} />}
    </>}
  </form>;
}
