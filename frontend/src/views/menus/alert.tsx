import type { ReactNode } from "react";
import { Button, Modal, type ButtonVariant } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ActionError } from "@/stores/actions/messages";
import { openModal } from "./shared";

interface Alert {
  title: ReactNode;
  body: ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: ButtonVariant;
  onConfirm?(): void;
}

export function openAlert({ title, body, confirmText = t("BddRzS"), cancelText, variant, onConfirm }: Alert) {
  openModal((close) => <Modal size="small" title={title} subtitle={body} onClose={close} footer={<>
    {cancelText && <Button variant="secondary" onClick={close}>{cancelText}</Button>}
    <Button autoFocus variant={variant} onClick={() => { onConfirm?.(); close(); }}>{confirmText}</Button>
  </>} />);
}

export function showActionError(error: unknown) {
  if (error instanceof ActionError) openAlert({ title: error.title, body: error.message });
  else showToast(error instanceof Error ? error.message : String(error), { kind: "error" });
}
