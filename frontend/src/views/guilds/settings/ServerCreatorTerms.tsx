import { useState } from "react";
import { Button, Checkbox, Modal, Text } from "@/components/common";
import { t } from "@/i18n";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { openModal } from "@/views/menus/shared";
import { consent } from "./ServerCreatorEnrollment";

export async function acceptMonetizationTerms(session: Pick<PrivatePanelSession, "request">, guildId: string, accepted: boolean) {
  if (!accepted) throw new Error(t("F8FvUy"));
  await session.request("POST", `/guilds/${guildId}/creator-monetization/accept-terms`);
}

function MonetizationTerms({ guildId, session, close }: { guildId: string; session: PrivatePanelSession; close(): void }) {
  const [accepted, accept] = useState(false);
  const [saving, save] = useState(false);
  const [failed, fail] = useState(false);
  async function confirm() {
    save(true); fail(false);
    try {
      await acceptMonetizationTerms(session, guildId, accepted);
      close();
    } catch { fail(true); }
    finally { save(false); }
  }
  return <Modal title={t("22itmo")} subtitle={t("kdbm9C")} onClose={close} dismissable={!saving} footer={<>
    <Button variant="secondary" disabled={saving} onClick={close}>{t("ETE/oC")}</Button>
    <Button submitting={saving} disabled={!accepted} onClick={() => void confirm()}>{t("cY+Oob")}</Button>
  </>}>
    <Checkbox checked={accepted} disabled={saving} onChange={accept}>{consent()}</Checkbox>
    {failed && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{t("F8FvUy")}</Text>}
  </Modal>;
}

export function openMonetizationTerms(guildId: string, session: PrivatePanelSession) {
  openModal((close) => <MonetizationTerms guildId={guildId} session={session} close={close} />);
}
