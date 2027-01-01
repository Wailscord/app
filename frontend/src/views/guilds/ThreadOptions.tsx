import { Select } from "@/components/common";
import { t } from "@/i18n";
import { THREAD_ARCHIVE_OPTIONS, type channelSettingsForm, type ChannelDraft } from "@/stores/actions/channelSettings";
import { ToggleSetting } from "@/views/settings/ui";
import { ControlField } from "./settings/fields";

export function ThreadOptions({ form, change, disabled }: {
  form: ReturnType<typeof channelSettingsForm>; change: (draft: ChannelDraft) => void; disabled: boolean;
}) {
  const description = form.thread ? (form.post ? "3aJN9M" : "YUXr4Z") : (form.forum ? "fyXclY" : "W3Noi9");
  return <>
    {form.hasArchive && <ControlField label={t("FGjMZS")} helperText={t(description)} disabled={disabled}>
      <Select aria-label={t("FGjMZS")} disabled={disabled} value={String(form.archive)}
        options={THREAD_ARCHIVE_OPTIONS.map(({ minutes, label }) => ({ value: String(minutes), label: t(label) }))}
        onChange={(value) => change(form.thread ? { auto_archive_duration: Number(value) } : { default_auto_archive_duration: Number(value) })} />
    </ControlField>}
    {form.hasInvitable && <ToggleSetting title={t("s2rpNf")} subtitle={t("cSyXJk")} value={form.invitable} disabled={disabled}
      onChange={(invitable) => change({ invitable })} />}
  </>;
}
