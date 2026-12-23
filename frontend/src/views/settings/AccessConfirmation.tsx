import { useState, type ReactNode } from "react";
import { Button, Modal, Text } from "@/components/common";
import { t } from "@/i18n";
import { DiscordAPIError } from "@/stores/actions/messages";

export function errorMessage(err: unknown, fallback: string) {
  return err instanceof DiscordAPIError && err.status === 429 ? t("Whhv4w") : fallback;
}

export interface ConfirmationProps {
  title: ReactNode;
  label: string;
  children?: ReactNode;
  onConfirm: () => Promise<void>;
}

export function AccessConfirmation({ label, title, children, onConfirm, close }: ConfirmationProps & { close(): void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    setPending(true);
    setError("");
    try { await onConfirm(); close(); }
    catch (err) { setError(errorMessage(err, t("O1iRT8"))); }
    finally { setPending(false); }
  }
  return <Modal title={title} size="small" className="connectedAppsConfirm" dismissable={!pending} onClose={close} footer={<>
    <Button variant="secondary" disabled={pending} onClick={close}>{t("ETE/oC")}</Button>
    <Button variant="danger" disabled={pending} submitting={pending} onClick={() => void confirm()}>{error ? t("w3ND8L") : label}</Button>
  </>}>
    {children}
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </Modal>;
}
