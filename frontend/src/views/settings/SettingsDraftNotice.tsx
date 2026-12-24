import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Button, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { hasSettingsDraft, resetSettingsDraft, saveSettingsDraft, startSettingsDraft, useHasSettingsDraft } from "@/stores/actions/settingsDraft";
import { settingError } from "./prefs";

export function useSettingsDraftGuard() {
  const notice = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => startSettingsDraft(settingError), []);
  const blocksClose = useCallback(() => {
    if (!hasSettingsDraft()) return false;
    if (!reduced) notice.current?.animate([{ transform: "translateX(-4px)" }, { transform: "translateX(4px)" }, {}], { duration: 100, iterations: 3 });
    notice.current?.querySelector<HTMLElement>("button:enabled")?.focus({ preventScroll: true });
    return true;
  }, [reduced]);
  return { notice, blocksClose };
}

export function SettingsDraftNotice({ ref }: { ref: RefObject<HTMLDivElement | null> }) {
  const unsaved = useHasSettingsDraft();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  if (!unsaved) return null;
  async function save() {
    setSaving(true);
    setError("");
    try { await saveSettingsDraft(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setSaving(false); }
  }
  function reset() {
    setError("");
    resetSettingsDraft();
  }
  return <div ref={ref} className="settingsDraftNotice">
    {error ? <Text role="alert" color="text-feedback-critical">{error}</Text> : <Text role="status">{t("GP7JLE")}</Text>}
    <Button variant="secondary" size="small" disabled={saving} onClick={reset}>{t("Rtib2H")}</Button>
    <Button size="small" submitting={saving} onClick={() => void save()}>{t("XYBEaV")}</Button>
  </div>;
}
