import { useState } from "react";
import { Button, Modal } from "@/components/common";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import { DiscordAPIError, responseInSession } from "@/stores/actions/messages";
import { getCurrentUserId } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { ToggleSetting } from "@/views/settings/ui";
import { addressValid, emptyAddress } from "./billingAddress";
import { BillingAddressFields } from "./BillingAddressFields";
import { billingAccess, billingSessionId } from "./data";

function ReceiptDownload({ paymentId, country, account, session, close }: {
  paymentId: string; country: string; account: string; session: number; close(): void;
}) {
  const [address, setAddress] = useState({ ...emptyAddress, country });
  const [override, setOverride] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const download = async () => {
    setBusy(true); setError("");
    try {
      billingAccess(null, account, session);
      await responseInSession(DiscordService.saveReceipt(account, paymentId, override ? { ...address } : null));
    } catch (failure) {
      setError(failure instanceof DiscordAPIError && failure.status !== 0 && failure.body.message || t("4eT6rr"));
    } finally { setBusy(false); }
  };
  return <Modal title={t("onRIxS")} onClose={close} footer={<Button autoFocus submitting={busy} disabled={override && !addressValid(address)}
    onClick={() => void download()}>{t("uqZjLi")}</Button>}>
    <div className="billingReceipt">
      <ToggleSetting title={t("aJg+oS")} subtitle={t("2p1XJW")} value={override} onChange={setOverride} />
      {override && <BillingAddressFields address={address} onChange={setAddress} disabled={busy} layout="settingsUS" />}
      {error && <div role="alert">{error}</div>}
    </div>
  </Modal>;
}

export function openReceiptDownload(paymentId: string, country: string): void {
  const account = getCurrentUserId();
  const session = billingSessionId();
  if (account) openModal((close) => <ReceiptDownload paymentId={paymentId} country={country} account={account} session={session} close={close} />);
}
