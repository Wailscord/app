import { useState } from "react";
import { Button, Text } from "@/components/common";
import type { ConnectionSetting } from "@/discord/connections";
import { supportsConnectionMetadata } from "@/discord/connectionMetadata";
import { t } from "@/i18n";
import type { SettingsConnection } from "@/stores/actions/connections";
import { DiscordAPIError } from "@/stores/actions/messages";
import { providers } from "./connectionProviders";
import { ToggleSetting } from "./ui";
import "./connectedApps.css";

interface Props { account: SettingsConnection; saving: boolean; onSave: (field: ConnectionSetting, enabled: boolean) => Promise<void> }

export function ConnectionToggles({ account, saving, onSave }: Props) {
  const [failed, setFailed] = useState<{ field: ConnectionSetting; enabled: boolean; message: string }>();
  const { type, settings } = account;
  const reconnect = !account.verified || account.revoked;
  const hasMetadata = supportsConnectionMetadata(type);
  const provider = Object.hasOwn(providers, type) ? providers[type][0] : type;
  async function save(field: ConnectionSetting, enabled: boolean) {
    setFailed(undefined);
    try { await onSave(field, enabled); }
    catch (error) { setFailed({ field, enabled, message: t(error instanceof DiscordAPIError && error.status === 429 ? "Whhv4w" : "+gWbn7") }); }
  }
  function toggle(field: ConnectionSetting, title: string, subtitle?: string) {
    const value = settings[field];
    if (value == null && !(field === "metadata_visibility" && hasMetadata)) return null;
    const disabled = saving || (reconnect && !value) || (field === "metadata_visibility" && (!settings.visibility || value == null));
    return <ToggleSetting title={title} subtitle={subtitle} value={value ?? false} disabled={disabled} onChange={(enabled) => void save(field, enabled)} />;
  }
  return <>
    {toggle("visibility", t("f7yOAX"))}
    {toggle("metadata_visibility", t("FYKGsL"))}
    {toggle("show_activity", t("6u6J0q", { platform: provider }))}
    {toggle("friend_sync", t("+KCMSi"), type === "contacts" ? "Discord can add mutual contacts who also have friend sync enabled." : undefined)}
    {failed && <div className="connectedAppsRetry">
      <Text role="alert" color="text-feedback-critical" variant="body-sm/normal">{failed.message}</Text>
      <Button size="small" variant="secondary" disabled={saving} onClick={() => void save(failed.field, failed.enabled)}>{t("w3ND8L")}</Button>
    </div>}
  </>;
}
