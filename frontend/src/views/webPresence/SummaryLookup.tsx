import { useEffect, useRef, useState } from "react";
import { Button, Text, TextInput } from "@/components/common";
import { t } from "@/i18n";
import { findWebSummary, type SummaryLookup as Result, type WebSummary } from "@/stores/actions/webPresence";
import { SummaryCard } from "./SummaryCard";

export const SummaryRemoved = () => <Text role="status" aria-live="polite" variant="body-md/medium">{t("1mJqX+")}</Text>;

export function SummaryLookup({ guildId, disabled, removed, onRemove }: { guildId: string; disabled: boolean; removed: boolean; onRemove(summary: WebSummary): void }) {
  const [link, setLink] = useState("");
  const [result, setResult] = useState<Result>({});
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(removed);
  const input = useRef<HTMLInputElement>(null), request = useRef(0);
  useEffect(() => {
    input.current?.focus();
    return () => { request.current++; };
  }, []);
  async function find() {
    const current = ++request.current;
    setSuccess(false);
    setResult({});
    setBusy(true);
    const found = await findWebSummary(guildId, link);
    if (current !== request.current) return;
    setResult(found);
    setBusy(false);
  }
  function change(value: string) {
    request.current++;
    setBusy(false);
    setResult({});
    setSuccess(false);
    setLink(value);
  }
  return <div className="webLookup">
    <Text variant="body-md/normal" color="text-subtle">{t("Ai3shX")}</Text>
    {success && <SummaryRemoved />}
    <TextInput label={t("Huen+/")} inputRef={input} value={link} disabled={disabled} error={result.error && t(result.error)} onChange={change}
      onKeyDown={(event) => { if (event.key === "Enter" && !busy && !disabled) { event.preventDefault(); void find(); } }} />
    <Button variant="secondary" disabled={disabled || busy} onClick={() => void find()}>{t("bToMNg")}</Button>
    <div role="status" aria-live="polite" aria-busy={busy}>{busy && <Text variant="body-sm/normal">{t("FXzsGB")}</Text>}</div>
    {result.summary && <div role="list" aria-label={t("rPS02g")}><SummaryCard summary={result.summary} disabled={disabled} lookup onRemove={onRemove} /></div>}
  </div>;
}
