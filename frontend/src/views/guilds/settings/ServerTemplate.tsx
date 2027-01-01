import { ControlField } from "./fields";
import { CopyField } from "./CopyField";
import { SaveBar } from "./SaveBar";
import type { ServerEditorProps } from "./ServerEditor";
import { useEffect, useState, type ComponentType, useLayoutEffect } from "react";
import { Button, ConfirmModal, Heading, Spinner, Text, TextArea, TextInput } from "@/components/common";
import { t, tx } from "@/i18n";
import { CircleCheckIcon, CircleXIcon, type IconProps } from "@/icons";
import { canManageTemplate, guildTemplate, type GuildTemplate, type TemplateChange } from "@/stores/actions/guildTemplates";
import { useAccess } from "@/stores/channelAccess";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { useServerSession } from "../ServerIconInput";
import { TemplatePreview } from "../TemplatePreview";

interface Props {
  guildId: string;
  closeSettings: () => void;
  onState: ServerEditorProps["onState"];
}

function TemplateList({ title, icon: Icon, color, items }: { title: string; icon: ComponentType<IconProps>; color: string; items: string[] }) {
  return <div>
    <Text variant="body-sm/medium" color="text-strong">{title}</Text>
    {items.map((item) => <Text key={item} variant="body-sm/normal"><Icon size="sm" color={color} />{item}</Text>)}
  </div>;
}

export function ServerTemplate({ guildId, closeSettings, onState }: Props) {
  const allowed = useAccess(() => canManageTemplate(guildId));
  const me = useCurrentUser();
  return <div className="guildTemplateSettings">
    <Heading variant="heading-lg/semibold">{t("KUw7Ss")}</Heading>
    <Text variant="body-sm/normal">{tx("c0m8bK")}</Text>
    <div className="guildTemplateContents">
      <TemplateList title={t("f8u+VO")} icon={CircleCheckIcon} color="var(--green-360)" items={[t("K2tn16"), t("om5gNq"), t("/VNqdD")]} />
      <TemplateList title={t("8zhJEr")} icon={CircleXIcon} color="var(--red-400)" items={[t("WOKI6t"), t("ddhDJH"), t("6Q/DHk")]} />
    </div>
    <hr />
    {allowed && me ? <TemplateEditor key={`${me.id}:${guildId}`} account={me.id} guildId={guildId} closeSettings={closeSettings} onState={onState} />
      : <Text color="text-muted" role="alert">{t("f0IPAG")}</Text>}
  </div>;
}

function TemplateEditor({ guildId, account, closeSettings, onState }: Props & { account: string }) {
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
  const changed = !!template && (name.trim() !== template.name || description.trim() !== (template.description ?? ""));
  useLayoutEffect(() => { onState({ dirty: changed, busy }); }, [onState, changed, busy]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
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
  const invalid = name.trim().length < 2;
  const link = template ? `https://discord.new/${template.code}` : "";
  const submit = () => {
    if (invalid || (template && !changed)) return;
    void apply(template ? { action: "edit", code: template.code, name, description } : { action: "create", name, description });
  };
  return <form className="guildTemplateForm" onSubmit={(event) => { event.preventDefault(); submit(); }}>
    <TextInput autoFocus required label={t("z1a9R1")} value={name} onChange={setName} placeholder={t("bMlpvk")} maxLength={100}
      disabled={busy} error={invalid && name.length ? t("IHAlh1") : undefined} />
    <TextArea label={t("GxirWa")} value={description} onChange={setDescription} placeholder={t("n1FBXh")} maxLength={120} disabled={busy} />
    {failure}
    {!template && <Button type="submit" disabled={busy || invalid} submitting={busy}>{t("Wxdi8A")}</Button>}
    <SaveBar open={changed} submitting={busy} disabled={busy || invalid} onReset={() => reset(template)} onSave={submit} />
    {template && <>
      <ControlField label={t("zGGcLw")}>
        <CopyField value={link} hiddenText={hidden ? t("FDIKss") : undefined} label={t("zGGcLw")} />
      </ControlField>
      {template.is_dirty && <Text color="text-feedback-warning" variant="body-sm/normal">{t("aWsjtD")}</Text>}
      <div className="guildTemplateActions">
        {template.is_dirty && <Button disabled={busy} onClick={() => void apply({ action: "sync", code: template.code })}>{t("Nw+0Y/")}</Button>}
        <div>
          <Button variant="critical-secondary" disabled={busy} onClick={() => setDialog("delete")}>{t("cN/RFD")}</Button>
          <Button variant="secondary" disabled={busy} onClick={() => setDialog("preview")}>{t("YI3iV6")}</Button>
        </div>
      </div>
      {template.is_dirty && <Text variant="body-xs/normal" className="guildTemplateSync">{t("v0AVum", { timestamp: new Date(template.updated_at) })}</Text>}
      {dialog === "delete" && <ConfirmModal title={t("cN/RFD")} variant="danger" confirmText={t("cN/RFD")} cancelText={t("ETE/oC")}
        onConfirm={() => apply({ action: "delete", code: template.code })} onClose={() => setDialog(undefined)}>{t("apCQv/")}</ConfirmModal>}
      {dialog === "preview" && <TemplatePreview code={template.code} saved={template} account={account} close={() => setDialog(undefined)} onCreated={closeSettings} />}
    </>}
  </form>;
}
