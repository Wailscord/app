import { useEffect, useRef, useState } from "react";
import { Button, Field, Modal, Text, TextButton, TextInput, useFieldIds } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { DiscordAPIError, api } from "@/stores/actions/messages";
import { CopyField } from "@/views/guilds/settings/CopyField";
import { openModal } from "@/views/menus/shared";
import { InlineNotice } from "@/views/settings/ui";
import "./domainConnection.css";

function Value({ label, value }: { label: MessageKey; value: string }) {
  return <Field ids={useFieldIds()} label={t(label)}><CopyField value={value} label={t(label)} /></Field>;
}

function Instructions({ domain, proof, dns }: { domain: string; proof: string; dns: boolean }) {
  if (!dns) return <div className="domainProof">
    <Text tag="span">{t("p4ql7y")}</Text>
    <div className="domainRecord"><Value label="GL3q7k" value={`https://${domain}/.well-known/discord`} /><Value label="PVLriT" value={proof} /></div>
  </div>;
  return <div className="domainProof">
    <ol>
      <li><Text tag="span">{t("yOxxA+")}</Text></li>
      <li><Text tag="span">{t("cSURbq")}</Text><div className="domainRecord">
        <Value label="GL3q7k" value={`_discord.${domain}`} /><Value label="Ccmixu" value="TXT" /><Value label="PVLriT" value={proof} /></div></li>
    </ol>
    <InlineNotice>{t("CUBxDB")}</InlineNotice>
  </div>;
}

function failure(error: unknown) {
  if (!(error instanceof DiscordAPIError)) return t("+gWbn7");
  const errors = error.body.errors as { domain?: { _errors?: { message: string }[] } } | undefined;
  return errors?.domain?._errors?.[0]?.message ?? error.message;
}

export function DomainConnection({ onClose }: { onClose: () => void }) {
  const [domain, setDomain] = useState("");
  const [proof, setProof] = useState("");
  const [dns, setDNS] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  async function verify() {
    if (busy) return;
    if (!domain) { setError(t("eJEUvD")); return; }
    setBusy(true);
    setError("");
    try {
      await api("POST", `/users/@me/connections/domain/${encodeURIComponent(domain)}`, {});
      if (active.current) onClose();
    } catch (reason) {
      if (!active.current) return;
      const next = reason instanceof DiscordAPIError && "proof" in reason.body && typeof reason.body.proof === "string" ? reason.body.proof : "";
      if (next && !proof) setProof(next);
      else setError(failure(reason));
    } finally { if (active.current) setBusy(false); }
  }
  return <Modal title={t("7lo8+e")} subtitle={proof ? undefined : t("NxPUqY")} onClose={onClose}
    footerInput={proof ? <TextButton variant="secondary" onClick={() => { setProof(""); setError(""); }}>{t("13/7kX")}</TextButton> : undefined}
    footer={<>
      {proof ? <Button variant="secondary" onClick={() => { setDNS(!dns); setError(""); }}>{t(dns ? "CkfdNx" : "RhJMVQ")}</Button>
        : <Button variant="secondary" onClick={onClose}>{t("ETE/oC")}</Button>}
      <Button type="submit" form="connect-domain" submitting={busy}>{t(proof ? "13ofGu" : "PDTjLN")}</Button>
    </>}>
    <form id="connect-domain" noValidate onSubmit={(event) => { event.preventDefault(); void verify(); }}>
      {proof ? <>
        {error && <div className="domainError"><InlineNotice type="critical" role="alert">{error}</InlineNotice></div>}
        <Instructions domain={domain} proof={proof} dns={dns} />
      </> : <TextInput label={t("4jIAa+")} placeholder="example.com" maxLength={253} value={domain} onChange={setDomain} error={error} disabled={busy} required />}
    </form>
  </Modal>;
}

export function openDomainConnection() {
  openModal((close) => <DomainConnection onClose={close} />);
}
