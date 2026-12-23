import { FormItem, RadioGroup } from "@/components/common";
import { t } from "@/i18n";
import type { channelSettingsForm, ChannelDraft } from "@/stores/actions/channelSettings";

export function ForumDefaults({ form, change, disabled }: {
  form: ReturnType<typeof channelSettingsForm>; change: (draft: ChannelDraft) => void; disabled: boolean;
}) {
  return <>
    {form.canEditLayout && <FormItem title={t("kQvoC/")} description={t("mOSViT")}>
      <RadioGroup disabled={disabled} aria-label={t("kQvoC/")} value={String(form.layout)}
        options={[{ value: "1", label: t("4HXEZG") }, { value: "2", label: t("8RswJG") }]}
        onChange={(value) => change({ default_forum_layout: Number(value) })} />
    </FormItem>}
    {form.canEditSort && <FormItem title={t("gePre2")} description={t("165cVX")}>
      <RadioGroup disabled={disabled} aria-label={t("gePre2")} value={String(form.sortOrder)}
        options={[{ value: "0", label: t("ElZtzj") }, { value: "1", label: t("w28f3F") }]}
        onChange={(value) => change({ default_sort_order: Number(value) })} />
    </FormItem>}
    <FormItem title={t("Paxaug")} description={t("DqOl8J")}>
      <RadioGroup<typeof form.tagSetting> disabled={disabled} aria-label={t("Paxaug")} value={form.tagSetting}
        options={[{ value: "match_some", label: t("rQ0ctQ") }, { value: "match_all", label: t("FCXUu0") }]}
        onChange={(default_tag_setting) => change({ default_tag_setting })} />
    </FormItem>
  </>;
}
