import { useEffect, useRef, useState } from "react";
import { Button, Modal, TextInput } from "@/components/common";
import { t } from "@/i18n";
import { openModal } from "@/views/menus/shared";
import { providers } from "@/views/settings/connectionProviders";
import { startProviderConnection } from "./useProviderConnection";

type FederatedProvider = "bluesky";
const placeholders: Record<FederatedProvider, string> = { bluesky: "example.bsky.social" };

function FederatedConnection({ provider, close }: { provider: FederatedProvider; close: () => void }) {
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController>(undefined);
  useEffect(() => () => request.current?.abort(), []);
  const [serviceName] = providers[provider];
  const valid = /^.+\.[^.@]{2,}$/.test(handle);
  async function submit() {
    if (!valid || busy) return;
    const active = request.current = new AbortController();
    setBusy(true);
    setError("");
    try {
      await startProviderConnection(provider, handle.trim(), active.signal);
      close();
    } catch {
      if (!active.signal.aborted) { setError(t("7wbPNl")); setBusy(false); }
    }
  }
  return <Modal title={t("ImMhq+", { serviceName })} subtitle={t("7TByKh", { serviceName })} size="small" onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button type="submit" form="connect-federated" submitting={busy} disabled={!valid || busy}>{t("PDTjLN")}</Button>
  </>}>
    <form id="connect-federated" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <TextInput label={t("tZ9QFR")} placeholder={placeholders[provider]} value={handle} onChange={setHandle} error={error} disabled={busy}
        maxLength={256} autoComplete="off" spellCheck={false} autoFocus />
    </form>
  </Modal>;
}

export function openFederatedConnection(provider: FederatedProvider) {
  openModal((close) => <FederatedConnection provider={provider} close={close} />);
}
