import { RadioGroup, Select, Slider } from "@/components/common";
import { t, tx } from "@/i18n";
import type { channelSettingsForm, ChannelDraft } from "@/stores/actions/channelSettings";
import { useVoiceRegions } from "@/views/audio/voiceRegions";
import { ControlField } from "./settings/fields";

type VoiceSettings = NonNullable<ReturnType<typeof channelSettingsForm>["voice"]>;
type Props = { voice: VoiceSettings; change(fields: ChannelDraft): void; disabled: boolean };

const kbps = (value: number) => `${value}kbps`;

function RegionOverride({ voice, change, disabled }: Props) {
  const regions = useVoiceRegions(voice.guildId) ?? [];
  const label = t("Ms8bX+");
  return <ControlField label={label} description={t("dbTs+z")} disabled={disabled}>
    <Select aria-label={label} disabled={disabled} value={voice.region ?? ""} placeholder={voice.region ?? undefined}
      options={[{ value: "", label: t("JEmsap") }, ...regions.map((r) => ({ value: r.id, label: r.name }))]}
      onChange={(id) => change({ rtc_region: id || null })} />
  </ControlField>;
}

export function VoiceOptions(props: Props) {
  const { voice, change, disabled } = props;
  const maxKbps = voice.maxBitrate / 1000;
  return <>
    <ControlField label={t("w2d0vU")} helperText={maxKbps > 64 ? t("SbQJk5", { bitrate: 64 }) : undefined} disabled={disabled}>
      <Slider aria-label={t("w2d0vU")} value={Math.round(voice.bitrate / 1000)} min={8} max={maxKbps} disabled={disabled} formatValue={kbps}
        marks={[...new Set([8, 64, maxKbps])].map((value) => ({ value, label: kbps(value) }))} onChange={(value) => change({ bitrate: value * 1000 })} />
    </ControlField>
    <ControlField label={t("jhJEJs")} helperText={tx("c5W7Ss")} disabled={disabled}>
      <RadioGroup disabled={disabled} aria-label={t("jhJEJs")} value={String(voice.quality)}
        options={[{ value: "1", label: t("jjKYpu") }, { value: "2", label: t("7jOoJE") }]}
        onChange={(value) => change({ video_quality_mode: Number(value) })} />
    </ControlField>
    <ControlField label={t("/AoSGN")} helperText={tx(voice.stage ? "OqZI8D" : "8yb3JT")} disabled={disabled}>
      <Slider aria-label={t("/AoSGN")} value={voice.limit} min={0} max={voice.maxUsers} disabled={disabled}
        formatValue={(num) => num ? t("3uHFUR", { num }) : t("XX5ciX")}
        marks={[{ value: 0, label: "∞" }, { value: voice.maxUsers, label: String(voice.maxUsers) }]} onChange={(user_limit) => change({ user_limit })} />
    </ControlField>
    {!voice.stage && <RegionOverride {...props} />}
    {!voice.valid && <p role="alert" className="guilds-error">{t("4P+Xgt")}</p>}
  </>;
}
