import { useState, type ReactNode } from "react";
import { Button, Checkbox, Modal, TextArea, TextInput } from "@/components/common";
import { t } from "@/i18n";

interface FileDetails {
  filename: string;
  description: string;
  spoiler: boolean;
}

interface Props {
  initial: FileDetails;
  preview?: ReactNode;
  posted?: boolean;
  allowDescription: boolean;
  allowSpoiler?: boolean;
  onSave(details: FileDetails): void | Promise<void>;
  onClose(): void;
}

export function ModifyAttachment({ initial, preview, posted, allowDescription, allowSpoiler = true, onSave, onClose }: Props) {
  const [filename, setFilename] = useState(initial.filename);
  const [description, setDescription] = useState(initial.description);
  const [spoiler, setSpoiler] = useState(initial.spoiler);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const forced = filename.startsWith("SPOILER_");
  async function save() {
    if (saving) return;
    setSaving(true);
    setError(undefined);
    try {
      await onSave({ filename, description, spoiler: allowSpoiler && (forced || spoiler) });
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setSaving(false);
    }
  }
  return <Modal title={t("Y8ujqr")} size="small" onClose={onClose} footer={<>
    <Button variant="secondary" onClick={onClose}>{t("ETE/oC")}</Button>
    <Button variant="brand" submitting={saving} onClick={() => void save()}>{t("TY+auE")}</Button>
  </>}>
    <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
      {preview}
      <TextInput label={t("ILJuBq")} value={filename} onChange={setFilename} disabled={posted || saving} onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void save(); }
      }} />
      {allowDescription && <TextArea label={t("eOB2eR")} placeholder={t("RNH1jn")} value={description} onChange={setDescription}
        maxLength={1024} disabled={saving} />}
      {allowSpoiler && <Checkbox checked={forced || spoiler} disabled={forced || saving} onChange={setSpoiler}>{t("gsI+xC")}</Checkbox>}
      {error && <div role="alert" className="accessoryError">{error}</div>}
    </div>
  </Modal>;
}

export function AttachmentPreview({ src }: { src: string }) {
  return <img alt="" src={src} style={{ maxHeight: 150, maxWidth: "calc(100% - 32px)", objectFit: "contain", justifySelf: "start", marginInlineStart: 16 }} />;
}
