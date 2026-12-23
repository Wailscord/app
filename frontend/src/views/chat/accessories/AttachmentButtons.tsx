import { useEffect } from "react";
import { ConfirmModal, Tooltip } from "@/components/common";
import type { Attachment, Message } from "@/discord/types";
import { PencilIcon, TrashIcon } from "@/icons";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { useMessageStore } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { openModal } from "@/views/menus/shared";
import { AttachmentFlags, hasFlag } from "../constants";
import { AttachmentPreview, ModifyAttachment } from "../ModifyAttachment";
import { attachmentTarget, canRemoveAttachment, patchAttachment } from "../message/attachmentEdits";
import { messageAction } from "../message/dialogs";
import type { MediaKind } from "./mosaic";

interface Props {
  message: Message;
  file: Attachment;
  kind: MediaKind;
  single?: boolean;
}

function AttachmentDialog({ message, file, kind, remove, generation, close }: Props & {
  remove: boolean; generation: number; close(): void;
}) {
  function valid() {
    const current = generation === useMessageStore.getState().generation && attachmentTarget(message, file);
    return !!current && (!remove || canRemoveAttachment(current, file));
  }
  const allowed = useAccess(valid);
  useMessageStore(valid);
  useEffect(() => { if (!allowed) close(); }, [allowed, close]);
  if (!allowed) return null;
  if (remove) return <ConfirmModal title={t("CbTIEo")} confirmText={t("kFwAsa")} cancelText={t("ETE/oC")} onClose={close}
    onConfirm={() => { if (valid()) return messageAction(patchAttachment(message, file, null)); }}>
    {t("faHmO3")}
  </ConfirmModal>;
  const dot = file.filename.lastIndexOf(".");
  const filename = file.title == null || file.filename.startsWith("SPOILER_") ? file.filename : file.title + (dot > 0 ? file.filename.slice(dot) : "");
  const src = kind === "IMAGE" && proxied(file.proxy_url || file.url);
  return <ModifyAttachment posted initial={{ filename, description: file.description ?? "", spoiler: hasFlag(file.flags, AttachmentFlags.IS_SPOILER) }}
    preview={src && <AttachmentPreview src={src} />} allowDescription={kind === "IMAGE" || kind === "VIDEO"}
    onClose={close} onSave={(details) => { if (valid()) return patchAttachment(message, file, details); }} />;
}

export function AttachmentButtons(props: Props) {
  const edit = props.kind !== "CLIP" || !props.single;
  const remove = canRemoveAttachment(props.message, props.file);
  if (!edit && !remove) return null;
  function open(remove: boolean) {
    const generation = useMessageStore.getState().generation;
    openModal((close) => <AttachmentDialog {...props} remove={remove} generation={generation} close={close} />);
  }
  return <div className="attachmentButtons">
    {edit && <Tooltip text={t("Y8ujqr")}><button type="button" aria-label={t("Y8ujqr")} onClick={() => open(false)}><PencilIcon size="sm" /></button></Tooltip>}
    {remove && <Tooltip text={t("/XT3ij")}><button type="button" className="removeAttachment" aria-label={t("0+xZH0")} onClick={() => open(true)}><TrashIcon size="sm" /></button></Tooltip>}
  </div>;
}
