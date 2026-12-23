import { Button, FormDivider, FormItem, Heading, Select, Spinner, Text } from "@/components/common";
import { CircleCheckIcon, CircleMinusIcon, CircleXIcon, ClockIcon } from "@/icons";
import { t } from "@/i18n";
import { fullTimestamp, relativeTime } from "@/utils/dates";
import { loadStorefrontEntries, selectStorefrontPreview, useCommerceStore, type StorefrontEntry } from "@/views/gameProfile/commerce/store";
import { ToolPage } from "./ToolPage";

function PublishState({ selected, live }: { selected?: StorefrontEntry; live: boolean }) {
  if (!selected) return <div className="sdkPublishState" role="status"><Spinner /><Heading variant="heading-sm/semibold">{t("ZTNur7")}</Heading></div>;
  const date = selected.published_at;
  const scheduled = date !== null && Date.parse(date) > Date.now();
  const Icon = date === null ? CircleMinusIcon : scheduled ? ClockIcon : live ? CircleCheckIcon : CircleXIcon;
  const color = date === null ? "icon-feedback-warning" : scheduled ? "icon-feedback-info" : live ? "icon-feedback-positive" : "icon-muted";
  return <div className="sdkPublishState" role="status">
    <Icon color={`var(--${color})`} />
    <Heading level={4} variant="heading-sm/semibold" title={date ? fullTimestamp(date) : undefined}>{date === null ? t("CUAKSg") :
      t(scheduled ? "evGwDW" : live ? "rbAtUi" : "3x/M9Z", { timestamp: relativeTime(date) })}</Heading>
  </div>;
}

export function DraftPreview({ applicationId, enabled, pending, onEnable, onBack }: {
  applicationId: string; enabled: boolean; pending: boolean; onEnable: () => void; onBack: () => void;
}) {
  useCommerceStore((s) => s.v);
  const state = useCommerceStore.getState();
  const entries = state.storefrontEntries.get(applicationId);
  const liveId = state.storefronts.get(applicationId)?.value?.id;
  const selectedId = state.previewIds.get(applicationId) ?? liveId;
  const selected = entries?.value?.find((entry) => entry.id === selectedId);
  return <ToolPage title={t("QaMS5w")} description={t("8cYGJR")} footer={<Button variant="secondary" fullWidth onClick={onBack}>{t("13/7kX")}</Button>}>
    <FormDivider />
    {!enabled ? <div className="sdkPreviewCallout">
      <Text variant="body-sm/medium">{t("HJCvbw")}</Text>
      <Button size="small" onClick={onEnable} disabled={pending} submitting={pending}>{t("Utl/4Q")}</Button>
    </div> : entries?.state === "error" ? <div className="sdkPreviewCallout" role="alert">
      <Text variant="body-sm/medium">{t("oaE9Uk")}</Text>
      <Button size="small" variant="secondary" onClick={() => void loadStorefrontEntries(applicationId, true)}>{t("w3ND8L")}</Button>
    </div> : <>
      <PublishState selected={selected} live={selectedId === liveId} />
      {entries?.value && entries.value.length > 1 && <FormItem title={t("3nB2PV")}>
        <Select aria-label={t("3nB2PV")} value={selectedId} placeholder={t("OvBwPV")}
          onChange={(id) => void selectStorefrontPreview(applicationId, id)} options={entries.value.map((entry) => {
            const title = entry.title || t("OvBwPV");
            return { value: entry.id, label: entry.id === liveId ? t("eF1VJh", { title }) : entry.published_at === null ? t("dX2mQt", { title }) : title };
          })} />
      </FormItem>}
    </>}
  </ToolPage>;
}
