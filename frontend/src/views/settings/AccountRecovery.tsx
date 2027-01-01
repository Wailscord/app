import { useState, type ReactNode } from "react";
import { Anchor, Button, Checkbox, ConfirmModal, Heading, Modal, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { DownloadIcon, RefreshIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { formatBackupCode, type AccountSecuritySession, type BackupCode } from "@/stores/accountSecurity";
import { DiscordAPIError } from "@/stores/actions/messages";
import { getCurrentUser } from "@/stores/user";
import { Category } from "./ui";

export type RecoverySource = "verified" | "authenticator" | "security-key";

interface RecoveryProps {
  session: AccountSecuritySession;
  codes: BackupCode[];
  source: RecoverySource;
  verify(): void;
  close(): void;
  regenerated(codes: BackupCode[]): void;
  addPasskey: ReactNode;
}

function ActivationPrompt({ totp, download, addPasskey, close, verify }: {
  totp: boolean; download?: () => Promise<boolean>; addPasskey: ReactNode; close(): void; verify(): void;
}) {
  const [confirm, setConfirm] = useState(false), [downloaded, setDownloaded] = useState(false);
  const [saving, setSaving] = useState(false);
  async function save() {
    if (!download || saving) return;
    setSaving(true);
    try { if (await download()) setDownloaded(true); }
    finally { setSaving(false); }
  }
  return <>
    <Modal title={t(totp ? "Awk3Gw" : "7wPZln")} subtitle={tx("/Nhi8R")} className="accountActivated"
      onClosing={() => {
        if (saving) return false;
        if (!downloaded && download) { setConfirm(true); return false; }
      }} onClose={close}>
      {totp && addPasskey && <section>
        <Heading variant="heading-sm/semibold">{t("xMDCHa")}</Heading>
        <Text>{t("okgGTu")}</Text>
        <Text>{tx("OeGXVv", { learnMoreLink: "https://support.discord.com/hc/articles/219576828",
          $link: (label, key, href) => <Anchor key={key} href={href}>{label}</Anchor> })}</Text>
        {addPasskey}
      </section>}
      <section>
        <Heading variant="heading-sm/semibold">{t("qZZUy6")}</Heading>
        <Text>{tx(totp ? "M0Dogh" : "p59QLQ")}</Text>
        {download ? <Button size="small" variant="success" submitting={saving} disabled={saving} onClick={() => void save()}>{t("qZZUy6")}</Button> :
          <Button size="small" variant="success" onClick={verify}>{t("Jc2myK")}</Button>}
      </section>
    </Modal>
    {confirm && <ConfirmModal title={t("mwVXnI")} confirmText={t("MwSEoz")} cancelText={t("ETE/oC")} onConfirm={close} onClose={() => setConfirm(false)}>
      {t(totp ? "WJFPHJ" : "aoNIXB")}
    </ConfirmModal>}
  </>;
}

function recoveryError(error: unknown) {
  if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("F8FvUy"), { kind: "error" });
}

export function RecoveryCodes({ session, codes, source, verify, close, regenerated, addPasskey }: RecoveryProps) {
  const [prompt, setPrompt] = useState(source !== "verified");
  const [busy, setBusy] = useState(false);
  const regenerate = async () => {
    if (source !== "verified" || session.backupChallengeExpiresAt <= Date.now()) { verify(); return; }
    setBusy(true);
    try { regenerated(await session.regenerateBackupCodes()); }
    catch (error) {
      if (error instanceof DiscordAPIError && error.body.message) showToast(error.body.message, { kind: "error" });
      else recoveryError(error);
      if (!session.closed && session.backupChallengeExpiresAt <= Date.now()) verify();
    } finally { setBusy(false); }
  };
  async function download() {
    setBusy(true);
    try {
      const email = getCurrentUser()?.email;
      const caption = prompt && email ? t("uYWwh/", { email }) : undefined;
      return await session.saveBackupCodes(t("ycME+9"), caption);
    } catch (error) {
      recoveryError(error);
      return false;
    } finally { setBusy(false); }
  }
  const copy = async (item: BackupCode, notify: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await session.copyBackupCode(item);
      if (notify) showToast(t("mGZ66D"), { kind: "success" });
    } catch (error) {
      recoveryError(error);
    } finally { setBusy(false); }
  };
  if (prompt) return <ActivationPrompt totp={source === "authenticator"} addPasskey={addPasskey}
    download={codes.length ? download : undefined} verify={verify} close={codes.length ? () => setPrompt(false) : close} />;
  const canCopy = typeof navigator.clipboard?.writeText === "function";
  return <Category title={t("fC9qV0")} subtitle={tx("tp7zEK")}>
    <ul className="accountSecurityCodes">{codes.map((item, index) => {
      const content = <><Checkbox checked={item.consumed} displayOnly /><Text tag="span">{formatBackupCode(item.code)}</Text>
        {item.consumed && <span className="hiddenVisually">{t("ycME+9")}</span>}</>;
      return <li key={index}>{canCopy ? <button className="wc-focus-ring" aria-disabled={busy}
        onClick={() => void copy(item, true)} onKeyDown={(event) => {
          if (event.key === "c" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) void copy(item, false);
          }
        }}>{content}</button> : content}</li>;
    })}</ul>
    <div className="accountSecurityActions">
      <Button variant="secondary" size="small" icon={DownloadIcon} disabled={busy} onClick={download}>{t("OO+Nib")}</Button>
      <Button variant="secondary" size="small" icon={RefreshIcon} disabled={busy} submitting={busy} onClick={() => void regenerate()}>{t("3x962E")}</Button>
    </div>
  </Category>;
}
