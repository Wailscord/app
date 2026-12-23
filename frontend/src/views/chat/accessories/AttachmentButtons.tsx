import { useEffect } from "react";
import { ConfirmModal, Tooltip } from "@/components/common";
import type { Attachment, Message } from "@/discord/types";
import type { IconButtonProps } from "@/extensions/api";
import { useContributions } from "@/extensions/registry";
import { Slot } from "@/extensions/Slot";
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
import { useAttachment } from "./AttachmentActions";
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

export function AttachmentButton({ label, pressed, disabled, onClick, onContextMenu, children }: IconButtonProps) {
  return <Tooltip text={label}><button type="button" aria-label={label} aria-pressed={pressed} disabled={disabled}
    onClick={onClick} onContextMenu={onContextMenu}>{children}</button></Tooltip>;
}

export function AttachmentButtons({ message, ...props }: Omit<Props, "message"> & { message?: Message }) {
  const extended = useContributions((s) => s.slots.some((entry) => entry.slot === "attachment.actions"));
  const { target } = useAttachment(props.file);
  const edit = !!message && (props.kind !== "CLIP" || !props.single);
  const remove = !!message && canRemoveAttachment(message, props.file);
  if (!edit && !remove && !(extended && target)) return null;
  function open(remove: boolean) {
    if (!message) return;
    const generation = useMessageStore.getState().generation;
    openModal((close) => <AttachmentDialog {...props} message={message} remove={remove} generation={generation} close={close} />);
  }
  return <div className="attachmentButtons">
    {target && <Slot name="attachment.actions" props={target} />}
    {edit && <Tooltip text={t("Y8ujqr")}><button type="button" aria-label={t("Y8ujqr")} onClick={() => open(false)}><PencilIcon size="sm" /></button></Tooltip>}
    {remove && <Tooltip text={t("/XT3ij")}><button type="button" className="removeAttachment" aria-label={t("0+xZH0")} onClick={() => open(true)}><TrashIcon size="sm" /></button></Tooltip>}
  </div>;
}
