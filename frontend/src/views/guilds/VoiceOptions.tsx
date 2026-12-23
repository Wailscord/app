import type { ReactNode } from "react";
import { FormItem, RadioGroup, Select, Slider } from "@/components/common";
import { t, tx } from "@/i18n";
import type { channelSettingsForm, ChannelDraft } from "@/stores/actions/channelSettings";
import { useVoiceRegions } from "@/views/audio/voiceRegions";

type VoiceSettings = NonNullable<ReturnType<typeof channelSettingsForm>["voice"]>;
type Props = { voice: VoiceSettings; change(fields: ChannelDraft): void; disabled: boolean };

function RegionOverride({ voice, change, disabled }: Props) {
  const regions = useVoiceRegions(voice.guildId) ?? [];
  const label = t("Ms8bX+");
  return <FormItem title={label} description={t("dbTs+z")}>
    <Select aria-label={label} disabled={disabled} value={voice.region ?? ""} placeholder={voice.region ?? undefined}
      options={[{ value: "", label: t("JEmsap") }, ...regions.map((r) => ({ value: r.id, label: r.name }))]}
      onChange={(id) => change({ rtc_region: id || null })} />
  </FormItem>;
}

interface RangeProps {
  label: string;
  description?: ReactNode;
  value: number;
  text: string;
  min: number;
  max: number;
  marks: ReactNode;
  disabled: boolean;
  onChange(value: number): void;
}

function VoiceRange({ label, description, value, text, min, max, marks, disabled, onChange }: RangeProps) {
  return <FormItem title={<span className="guilds-rangeLabel">{label}<output>{text}</output></span>} description={description}>
    <Slider aria-label={label} aria-valuetext={text} value={value} min={min} max={max} disabled={disabled} onChange={onChange} />
    <div className="guilds-rangeMarks" aria-hidden>{marks}</div>
  </FormItem>;
}

export function VoiceOptions(props: Props) {
  const { voice, change, disabled } = props;
  const maxKbps = voice.maxBitrate / 1000;
  const kbps = Math.round(voice.bitrate / 1000);
  return <>
    <VoiceRange label={t("w2d0vU")} description={maxKbps > 64 ? t("SbQJk5", { bitrate: 64 }) : undefined}
      value={kbps} text={`${kbps}kbps`} min={8} max={maxKbps}
      marks={<>8kbps{maxKbps > 64 && <span style={{ left: `${100 * (64 - 8) / (maxKbps - 8)}%` }}>64kbps</span>}<span>{maxKbps}kbps</span></>}
      disabled={disabled} onChange={(value) => change({ bitrate: value * 1000 })} />
    <FormItem title={t("jhJEJs")} description={tx("c5W7Ss")}>
      <RadioGroup disabled={disabled} aria-label={t("jhJEJs")} value={String(voice.quality)}
        options={[{ value: "1", label: t("jjKYpu") }, { value: "2", label: t("7jOoJE") }]}
        onChange={(value) => change({ video_quality_mode: Number(value) })} />
    </FormItem>
    <VoiceRange label={t("/AoSGN")} description={tx(voice.stage ? "OqZI8D" : "8yb3JT")} value={voice.limit}
      text={voice.limit ? t("3uHFUR", { num: voice.limit }) : t("XX5ciX")} min={0} max={voice.maxUsers}
      marks={<>∞<span>{voice.maxUsers}</span></>}
      disabled={disabled} onChange={(user_limit) => change({ user_limit })} />
    {!voice.stage && <RegionOverride {...props} />}
    {!voice.valid && <p role="alert" className="guilds-error">{t("4P+Xgt")}</p>}
  </>;
}
