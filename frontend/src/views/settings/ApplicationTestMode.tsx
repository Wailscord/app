import { useEffect, useRef, useState } from "react";
import { Button, Field, Modal, Select, Text, TextInput, useFieldIds } from "@/components/common";
import { applicationOrigin } from "@/discord/embeddedActivities";
import { t } from "@/i18n";
import { authorizeApplicationTestMode, resetApplicationTestMode, resetApplicationTestModeError, useApplicationTestMode, useTestModeAttempt } from "@/stores/testMode";
import { useUserStore } from "@/stores/user";
import { ToggleSetting } from "./ui";

type OriginType = "localhost" | "proxy" | null;

export function ApplicationTestModeDialog({ onClose }: { onClose(): void }) {
  const { applicationId, authorizing, error } = useApplicationTestMode();
  const [appId, setAppId] = useState(applicationId ?? "");
  const [port, setPort] = useState("8080");
  const [origin, setOrigin] = useState<OriginType>("localhost");
  const originIds = useFieldIds();
  const [originError, setOriginError] = useState(false);
  const session = useRef(useUserStore.getState().authSession);
  const account = useRef(useUserStore.getState().currentUserId);
  const attempt = useTestModeAttempt();
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; resetApplicationTestModeError(); };
  }, []);
  const pending = authorizing.size > 0;
  const validId = /^\d{0,19}$/.test(appId);
  const validPort = /^\d{1,5}$/.test(port);
  const originDisabled = !validId || !appId || pending;
  const removing = applicationId !== null && applicationId === appId;
  const disabled = pending || !validId || appId.length === 0 || (origin === "localhost" && !validPort);
  function closing() { open.current = false; attempt.cancel(); }
  function close() { closing(); resetApplicationTestModeError(); onClose(); }
  async function submit() {
    if (disabled || !open.current) return;
    if (removing) {
      resetApplicationTestMode();
      setAppId("");
      setOrigin(null);
      return;
    }
    resetApplicationTestModeError();
    let originURL: string | undefined;
    if (origin === "localhost") originURL = `https://localhost:${port}`;
    if (origin === "proxy") {
      try { originURL = applicationOrigin(appId); }
      catch { setOriginError(true); return; }
    }
    const signal = attempt.begin();
    const application = await authorizeApplicationTestMode(appId, originURL, signal);
    const current = useUserStore.getState();
    if (application && !signal.aborted && open.current && current.currentUserId === account.current && current.authSession === session.current) close();
  }
  return <Modal title={t("f8fzky")} subtitle={t("a6Vill")} onClose={close} onClosing={closing}
    footer={<>
      <Button variant="link" onClick={close}>{t("4gTnU0")}</Button>
      <Button variant={removing ? "danger" : "success"} disabled={disabled} submitting={pending} onClick={() => void submit()}>{t(removing ? "d6TR3I" : "qwuK5I")}</Button>
    </>}>
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {error && <Text color="text-danger" role="alert">{error}</Text>}
      <TextInput label={t("P6TzgI")} required value={appId} maxLength={19} inputMode="numeric" disabled={pending}
        error={!validId || originError ? t("gPNgKO") : undefined} onChange={(value) => { setAppId(value); setOriginError(false); }} />
      <Field ids={originIds} label={t("/GTqXG")} disabled={originDisabled}>
        <Select<Exclude<OriginType, null>> aria-label={t("/GTqXG")} value={origin} disabled={originDisabled} placeholder="URL Origin Type"
          options={[{ value: "localhost", label: t("+Y9Y6r") }, { value: "proxy", label: t("uaksyW") }]} onChange={(value) => { setOrigin(value); setOriginError(false); }} />
      </Field>
      {origin === "localhost" && <TextInput label={t("fF4zxq")} required value={port} maxLength={5} inputMode="numeric" disabled={pending}
        onChange={(value) => { if (/^\d{0,5}$/.test(value)) setPort(value); }} />}
    </div>
  </Modal>;
}

export function ApplicationTestModeSetting() {
  const applicationId = useApplicationTestMode((state) => state.applicationId);
  const branchesError = useApplicationTestMode((state) => state.branchesError);
  const account = useUserStore((state) => state.currentUserId);
  const session = useUserStore((state) => state.authSession);
  const [dialog, setDialog] = useState<{ account: typeof account; session: typeof session } | null>(null);
  return <>
    <ToggleSetting title={t("erOqlh")} subtitle={t("52hMnD")} value={applicationId !== null}
      onChange={(enabled) => { if (enabled) { resetApplicationTestModeError(); setDialog({ account, session }); } else resetApplicationTestMode(); }} />
    {branchesError && <Text color="text-danger" role="alert">{branchesError}</Text>}
    {dialog && dialog.account === account && dialog.session === session && <ApplicationTestModeDialog onClose={() => setDialog(null)} />}
  </>;
}
