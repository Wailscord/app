import { useEffect, useRef, useState } from "react";
import { Button, CopyButton, Field, Modal, Text, TextInput, useFieldIds } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { DiscordAPIError, api } from "@/stores/actions/messages";
import { openModal } from "@/views/menus/shared";
import "./domainConnection.css";

function Value({ label, value }: { label: MessageKey; value: string }) {
  const ids = useFieldIds();
  return <Field ids={ids} label={t(label)}><TextInput id={ids.controlId} readOnly value={value} trailing={<CopyButton text={value} />} /></Field>;
}

function Instructions({ domain, proof, dns }: { domain: string; proof: string; dns: boolean }) {
  if (!dns) return <div className="domainConnection"><Text>{t("p4ql7y")}</Text>
    <Value label="GL3q7k" value={`https://${domain}/.well-known/discord`} /><Value label="PVLriT" value={proof} /></div>;
  return <div className="domainConnection"><ol>
    <li><Text tag="span">{t("yOxxA+")}</Text></li>
    <li><Text tag="span">{t("cSURbq")}</Text><div className="domainConnection">
      <Value label="GL3q7k" value={`_discord.${domain}`} /><Value label="Ccmixu" value="TXT" /><Value label="PVLriT" value={proof} /></div></li>
  </ol><Text variant="body-sm/normal" className="domainConnectionNote">{t("CUBxDB")}</Text></div>;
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
  return <Modal title={t("7lo8+e")} subtitle={proof ? undefined : t("NxPUqY")} dismissable={!busy} onClose={onClose} footer={<>
    {proof && <><Button variant="secondary" disabled={busy} onClick={() => { setProof(""); setError(""); }}>{t("13/7kX")}</Button>
      <Button variant="secondary" disabled={busy} onClick={() => { setDNS(!dns); setError(""); }}>{t(dns ? "CkfdNx" : "RhJMVQ")}</Button></>}
    <Button type="submit" form="connect-domain" submitting={busy}>{t(proof ? "13ofGu" : "PDTjLN")}</Button>
  </>}>
    <form id="connect-domain" noValidate onSubmit={(event) => { event.preventDefault(); void verify(); }}>
      {proof ? <><Instructions domain={domain} proof={proof} dns={dns} />{error && <Text role="alert" color="text-feedback-critical">{error}</Text>}</>
        : <TextInput label={t("4jIAa+")} required autoFocus placeholder="example.com" maxLength={253} value={domain} error={error} disabled={busy} onChange={setDomain} />}
    </form>
  </Modal>;
}

export function openDomainConnection() {
  openModal((close) => <DomainConnection onClose={close} />);
}
