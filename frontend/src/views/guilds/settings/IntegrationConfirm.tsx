import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Modal, Text } from "@/components/common";
import { t } from "@/i18n";

interface Props {
  title: string;
  action: string;
  error: string;
  danger?: boolean;
  children: ReactNode;
  cancel(): void;
  submit(current: () => boolean): Promise<void>;
  success(): void;
}

export function IntegrationConfirm({ title, action, error, danger, children, cancel, submit, success }: Props) {
  const live = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  async function confirm() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      await submit(() => live.current);
      if (live.current) success();
    } catch {
      if (!live.current) return;
      setFailed(true);
      setPending(false);
    }
  }
  return <Modal title={title} size="small" onClose={cancel} dismissable={!pending} footer={<>
    <Button variant="secondary" onClick={cancel} disabled={pending}>{t("ETE/oC")}</Button>
    <Button variant={danger ? "danger" : "brand"} submitting={pending} onClick={confirm}>{action}</Button>
  </>}>
    <Text>{children}</Text>
    {failed && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </Modal>;
}
