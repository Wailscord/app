import { useEffect, useState } from "react";
import { Button, Field, Text, useFieldIds } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import { getLocale, t } from "@/i18n";
import { appChannelPermissions, canConfigureAppChannel, loadChannelApps, type AppChannelTarget, type ChannelAppSelection } from "@/stores/actions/appChannels";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import { computePermissions } from "@/stores/permission";
import { useUserStore } from "@/stores/user";
import { fuzzy } from "@/utils/fuzzy";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { AppIcon } from "@/views/discoverApps/AppCard";
import { installPermissionLabel } from "./permissionLabels";

interface Props extends AppChannelTarget {
  assigned?: string;
  selection?: ChannelAppSelection;
  disabled: boolean;
  onChange(app: ChannelAppSelection | undefined): void;
}

function useChoices({ guildId, channelId, editing }: AppChannelTarget) {
  const owner = useUserStore(s => s.authSession);
  const generation = useLurkingStore(s => s.generation);
  const allowed = useAccess(() => canConfigureAppChannel({ guildId, channelId, editing }));
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<Awaited<ReturnType<typeof loadChannelApps>> | null>();
  useEffect(() => {
    setResult(undefined);
    if (!allowed || !owner) return;
    let mounted = true;
    void loadChannelApps({ guildId, channelId, editing }, () => mounted).then(
      rows => { if (mounted) setResult(rows); },
      () => { if (mounted) setResult(null); },
    );
    return () => { mounted = false; };
  }, [guildId, channelId, editing, allowed, owner, generation, attempt]);
  return { allowed, result: allowed && owner ? result : undefined, retry: () => retry(n => n + 1) };
}

function missingPermissions(channelId: string | null) {
  const channel = getChannel(channelId);
  if (!channel) return t("RW4lJz");
  const mask = computePermissions(channel);
  const missing = appChannelPermissions.filter(key => !(mask & Permissions[key])).map(installPermissionLabel);
  return missing.length ? t("na1rJc", { count: missing.length, permissions: new Intl.ListFormat(getLocale()).format(missing) }) : t("RW4lJz");
}

export function AppChannelPicker(props: Props) {
  const { assigned, selection, editing, channelId, disabled, onChange } = props;
  const ids = useFieldIds();
  const { allowed, result, retry } = useChoices(props);
  const permissionHelp = useAccess(() => !allowed && editing ? missingPermissions(channelId) : undefined);
  useEffect(() => {
    if (!disabled && selection && (!result?.rows.includes(selection.app) || selection.previous !== (assigned ?? null))) onChange(undefined);
  }, [selection, assigned, result, disabled, onChange]);
  const cached = useApplications(() => assigned ? getApplication(assigned) : undefined);
  const original = result?.rows.find(row => row.id === assigned) ?? cached;
  useEffect(() => {
    if (snowflake(assigned) && !original && (!allowed || result !== undefined)) void loadApplication(assigned, true).catch(() => undefined);
  }, [assigned, original, allowed, result]);
  const label = t("oYTLIL");
  const selected = selection?.app ?? original;
  const empty = result?.rows.length === 0;
  return <Field ids={ids} label={label} helperText={permissionHelp}>
    <SearchableSelect label={label} text={selected?.name ?? assigned ?? ""} placeholder={t(empty ? "MlQm3T" : "F2FMFR")} value={selected?.id ?? ""} disabled={disabled || !result || empty}
      onChange={id => { const app = result?.select(id); if (app) onChange(app); }}
      options={query => {
        const needle = query.trim().toLowerCase();
        return (result?.rows ?? []).filter(row => !needle || fuzzy(needle, row.name.toLowerCase())).map(row => ({
          value: row.id, disabled: !!row.reason,
          label: <span className="guilds-channelAppOption">
            {row.icon && <AppIcon app={row} size={24} />}
            <span><bdi>{row.name}</bdi>{row.reason && <Text tag="span" variant="body-sm/normal" color="text-subtle">{t(row.reason)}</Text>}</span>
          </span>,
        }));
      }} />
    {result === null && <div className="guilds-channelAppError" role="alert">
      <Text variant="body-sm/normal" color="text-feedback-critical">{t("Sd9D/R")}</Text>
      <Button variant="secondary" size="small" onClick={retry} disabled={disabled}>{t("w3ND8L")}</Button>
    </div>}
  </Field>;
}
