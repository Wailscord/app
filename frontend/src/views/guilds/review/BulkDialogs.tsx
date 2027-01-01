import { useState } from "react";
import { Button, Modal, TextArea } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx, type MessageKey } from "@/i18n";
import { kickMembers, timeoutMembers, type BulkResult } from "@/stores/actions/bulkModeration";
import { TimeoutDuration } from "@/views/profile/moderation";
import { helpLink } from "@/views/settings/DataUsage";

interface Outcome { success: MessageKey; partial: MessageKey; failed: MessageKey }

export async function reportBulk(request: Promise<BulkResult>, outcome: Outcome) {
  let result: BulkResult;
  try { result = await request; } catch { return showToast(t(outcome.failed), { kind: "error" }); }
  const done = result.applied_user_ids.length + result.unchanged_user_ids.length, failed = result.failed.length;
  if (!done) showToast(t(outcome.failed), { kind: "error" });
  else if (failed) showToast(t(outcome.partial, { succeeded: done, failed }));
  else showToast(t(outcome.success, { count: done }), { kind: "success" });
}

interface Props { guildId: string; ids: string[]; close(): void }

export function BulkKickModal({ guildId, ids, close }: Props) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    await reportBulk(kickMembers(guildId, ids, reason), { success: "gUlqcY", partial: "opkFpf", failed: "Zq4ctl" });
    close();
  }
  return <Modal title={t("s/+WDQ", { count: ids.length })} subtitle={t("kcBqzH")} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button variant="danger" submitting={busy} onClick={() => void submit()}>{t("3glT6Z")}</Button>
  </>}>
    <TextArea label={t("+2QEPt")} maxLength={512} rows={2} value={reason} onChange={setReason} />
  </Modal>;
}

export function BulkTimeoutModal({ guildId, ids, close }: Props) {
  const [seconds, setSeconds] = useState(60);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    const until = new Date(Date.now() + 1000 * seconds).toISOString();
    await reportBulk(timeoutMembers(guildId, ids, until, reason), { success: "SxnIX5", partial: "MioRI/", failed: "sKXOvv" });
    close();
  }
  return <Modal title={t("zofkaV", { count: ids.length })} subtitle={tx("Ns83GT", { helpdeskArticle: "4413305239191", $link: helpLink })} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button submitting={busy} onClick={() => void submit()}>{t("MlPTIi")}</Button>
  </>}>
    <div className="bulkTimeoutForm">
      <TimeoutDuration value={seconds} onChange={setSeconds} />
      <TextArea label={t("ewHW15")} placeholder={t("GakiH1")} maxLength={512} rows={4} value={reason} onChange={setReason} />
    </div>
  </Modal>;
}
