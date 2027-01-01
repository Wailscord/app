import { useLayoutEffect, useMemo, useState } from "react";
import { Button, Modal, Spinner, Text, TextInput } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { WarningIcon } from "@/icons";
import { useExperimentBucket } from "@/stores/experiments";
import { updateFamilySettings, useFamilyCenter } from "@/stores/familyCenter";
import { ToggleSetting } from "@/views/settings/ui";
import { capAmount, capDisplay, capInput, familyMoney } from "./money";
import { useMountedFamilyPanel } from "./shared";
import type { FamilyActivityResponse, FamilyControlledSettings } from "./types";

interface Props {
  activity: FamilyActivityResponse;
  teenId: string;
  settings?: FamilyControlledSettings;
  readOnly: boolean;
}

function renewalDate() {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeZone: "UTC" }).format(next);
}

function LoadingDialog({ onClose }: { onClose(): void }) {
  return <Modal title={t("oBkFiL")} subtitle={t("IFguF2")} onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>{t("ETE/oC")}</Button>}><Spinner /></Modal>;
}

function SpendingDialog({ activity, settings, teenId, onClose }: Omit<Props, "readOnly"> & { onClose(): void }) {
  const cap = settings?.safetySettings?.spendingLimitSettings?.oneTimePurchaseLimit;
  const currency = (cap?.currency ?? activity.spending_limit?.currency ?? "usd").toLowerCase();
  const symbol = useMemo(() => new Intl.NumberFormat(undefined, { style: "currency", currency }).formatToParts(0)
    .find((part) => part.type === "currency")?.value ?? currency.toUpperCase(), [currency]);
  const [renewal] = useState(renewalDate), [draft, setDraft] = useState<string | null>(null);
  const busy = useFamilyCenter((s) => s.busy != null), mounted = useMountedFamilyPanel();
  const input = draft ?? capInput(cap), amount = capAmount(draft, cap?.amount, currency);
  const clearing = amount === null && cap != null;
  const spent = activity.monthly_purchases?.total_amount ?? 0;
  const warning = spent > 0 && amount != null && BigInt(amount) <= BigInt(spent);
  const save = async () => {
    if (busy || (amount == null && !clearing)) return;
    try {
      await updateFamilySettings(teenId, "safetySettings", {
        spendingLimitSettings: clearing ? {} : { oneTimePurchaseLimit: { amount, currency } },
      }, mounted);
      showToast(t("2WKfG1"), { kind: "success" });
      if (mounted()) onClose();
    } catch (error) {
      if (mounted() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("Wu8BK2"), { kind: "error" });
    }
  };
  return <Modal title={t("oBkFiL")} subtitle={t("IFguF2")} className="familyCapDialog" onClose={onClose}
    onClosing={() => busy ? false : undefined} footer={<>
      <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
      <Button variant={clearing ? "danger" : "brand"} disabled={busy || (amount == null && !clearing)} submitting={busy}
        onClick={() => void save()}>{t(clearing ? "JZDGJ8" : "R3BPH+")}</Button>
    </>}>
    <div className="familyCapFields">
      <Text variant="body-sm/semibold">{t("gMeekL")}</Text>
      <Text color="text-muted" variant="body-sm/normal">{t("IWdrfp", { date: renewal })}</Text>
      <TextInput aria-label={t("gMeekL")} value={input} inputMode="numeric" placeholder={t("YEnpaj")} prefix={input ? symbol : undefined}
        className={warning ? "familyCapWarning" : undefined} disabled={busy} onChange={(value) => setDraft(value.replaceAll(/[^0-9]/g, ""))} />
      {spent > 0 && <div className="familyCapSpend" role="status">
        {warning && <WarningIcon size="sm" color="var(--icon-feedback-warning)" />}
        <Text variant="body-sm/normal" color={warning ? "icon-feedback-warning" : "text-muted"}>
          {t(warning ? "Tk6x4X" : "pfAlRY", { amount: familyMoney({ amount: spent, currency }), date: renewal })}
        </Text>
      </div>}
    </div>
  </Modal>;
}

export function SpendingControls({ teenId, activity, readOnly, settings }: Props) {
  const [editing, setEditing] = useState(false);
  useLayoutEffect(() => { setEditing(false); }, [teenId, readOnly]);
  const extended = useExperimentBucket("2026-12-family-center-subscription-parental-consent") === 1;
  const mounted = useMountedFamilyPanel();
  const changing = useFamilyCenter((state) => state.busy != null);
  const busy = useFamilyCenter((state) => state.settingsLoading === teenId) || changing;
  const cap = readOnly ? activity.spending_limit : settings?.safetySettings?.spendingLimitSettings?.oneTimePurchaseLimit;
  const status = readOnly || settings ? capDisplay(cap, activity.monthly_purchases?.total_amount ?? 0, extended) : null;
  const allowed = readOnly ? activity.subscription_purchases_allowed : settings?.safetySettings?.subscriptionPurchasesAllowed;
  const changeSubscriptions = async (subscriptionPurchasesAllowed: boolean) => {
    try { await updateFamilySettings(teenId, "safetySettings", { subscriptionPurchasesAllowed }, mounted); }
    catch (error) {
      if (mounted() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("fZG8IY"), { kind: "error" });
    }
  };
  return <>
    <div className="familyControl familySpending">
      <div>
        <Text variant="body-md/medium">{t("gMeekL")}</Text>
        {extended && <Text variant="body-sm/normal" color="text-muted">{t("SOZoha")}</Text>}
        {status && <Text variant="body-sm/normal" color="text-subtle">{status.text}
          {status.detail && <>{status.text && " \u00b7 "}<Text variant="body-sm/normal" tag="span" color={status.warning ? "text-feedback-warning" : "text-feedback-critical"}>{status.detail}</Text></>}
        </Text>}
      </div>
      <Button variant="secondary" size="small" disabled={readOnly || changing} onClick={() => setEditing(true)}>{t("bt75uw")}</Button>
    </div>
    {allowed != null && <div className="familySubscriptions">
      <ToggleSetting title={t("bUeYRf")} subtitle={t("v4z/im")} value={allowed} disabled={readOnly || busy} onChange={(value) => void changeSubscriptions(value)} />
    </div>}
    {editing && !readOnly && (settings ? <SpendingDialog teenId={teenId} activity={activity} settings={settings} onClose={() => setEditing(false)} />
      : <LoadingDialog onClose={() => setEditing(false)} />)}
  </>;
}
