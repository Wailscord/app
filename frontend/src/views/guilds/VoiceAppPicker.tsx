import { useEffect, useLayoutEffect, useState } from "react";
import { Button, FormItem, Select, type SelectOption, Spinner, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { canEditVoiceApp, loadVoiceApps, type VoiceAppChoices, type VoiceAppSelection } from "@/stores/actions/voiceApps";
import { getApplication, useApplications } from "@/stores/applications";
import { useAccess } from "@/stores/channelAccess";
import { useExperimentStore } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { AppIcon } from "@/views/discoverApps/AppCard";

interface Props {
  channel: Channel;
  guildId: string;
  disabled: boolean;
  selection?: VoiceAppSelection;
  onChange(selection?: VoiceAppSelection): void;
}

export function VoiceAppPicker({ channel, guildId, disabled, selection, onChange }: Props) {
  const { id, application_id: assigned } = channel;
  const owner = useUserStore(s => s.authSession);
  const generation = useLurkingStore(s => s.generation);
  const eligible = () => canEditVoiceApp(channel);
  useExperimentStore(eligible);
  const allowed = useAccess(eligible);
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<VoiceAppChoices | null>();
  useLayoutEffect(() => {
    setResult(undefined);
    if (!allowed || !owner) return;
    let mounted = true;
    void loadVoiceApps(guildId, id, () => mounted).then(
      rows => { if (mounted) setResult(rows); },
      () => { if (mounted) setResult(null); },
    );
    return () => { mounted = false; };
  }, [guildId, id, allowed, owner, generation, attempt]);
  useEffect(() => {
    if (!disabled && selection && (!allowed || selection.session !== result?.session || selection.previous !== (assigned ?? null))) onChange();
  }, [allowed, assigned, result, selection, disabled, onChange]);
  const cached = useApplications(() => assigned ? getApplication(assigned) : undefined);
  if (!allowed || !owner) return null;

  const options: SelectOption<string>[] = (result?.rows ?? []).map(row => ({ value: row.id, label: <span className="guilds-channelAppOption">
    {row.image && <AppIcon app={row.image} size={24} />}<bdi>{row.name}</bdi>
  </span> }));
  if (assigned && !options.some(option => option.value === assigned)) {
    const current = result?.current?.id === assigned ? result.current : cached;
    options.unshift({ value: assigned, label: <span className="guilds-channelAppOption">
      {current?.icon && <AppIcon app={current} size={24} />}<bdi>{current?.name ?? assigned}</bdi>
    </span> });
  }
  const empty = options.length === 0;
  const label = t("AdT7SZ");
  options.push({ value: "", label: t("KEB4Rm") });
  return <FormItem title={label} description={t("wKSjL/")}>
    <Select aria-label={label} disabled={disabled || !result || empty} options={options}
      value={(selection ? selection.app?.id : assigned) ?? ""} onChange={value => onChange(result?.select(value || null))} />
    {result === undefined ? <Spinner type="pulsingEllipsis" aria-label={t("pfChQr")} /> :
      !result || result.failed ? <div className="guilds-channelAppError" role="alert">
        <Text variant="body-sm/normal" color="text-feedback-critical">{t("X2xOBn")}</Text>
        <Button variant="secondary" size="small" onClick={() => retry(n => n + 1)} disabled={disabled}>{t("w3ND8L")}</Button>
      </div> : empty && <Text variant="body-sm/normal" color="text-subtle">{t("4S6iHa")}</Text>}
  </FormItem>;
}
