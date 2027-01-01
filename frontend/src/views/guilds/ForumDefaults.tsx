import { FormDivider, Select } from "@/components/common";
import { t } from "@/i18n";
import type { channelSettingsForm, ChannelDraft } from "@/stores/actions/channelSettings";
import { ControlField } from "./settings/fields";

function LayoutPreview({ gallery }: { gallery: boolean }) {
  return <svg className="forumLayoutPreview" width="272" height="143" viewBox="0 0 272 143" fill="currentColor" aria-hidden="true">
    {gallery ? [0, 142].map((x) => <g key={x} transform={`translate(${x})`}>
      <g opacity=".5">
        <path d="M0 12A12 12 0 0 1 12 0h106a12 12 0 0 1 12 12v71H0Z" />
        <rect x="12" y="99" width="106" height="8" rx="4" />
        <rect x="12" y="123" width="32" height="8" rx="4" />
        <rect x="64" y="123" width="54" height="8" rx="4" />
      </g>
      <circle opacity=".24" cx="54" cy="127" r="2" />
      <rect x="51" y="28" width="28" height="28" rx="7" className="forumLayoutImage" />
      <rect x=".5" y=".5" width="129" height="142" rx="11.5" fill="none" stroke="currentColor" strokeOpacity=".3" />
    </g>) : <>
      <g opacity=".5">
        <rect x="12" y="27.5" width="168" height="8" rx="4" />
        <rect x="12" y="43.5" width="96" height="8" rx="4" />
        <rect x="12" y="67.5" width="168" height="8" rx="4" />
        <rect x="12" y="83.5" width="168" height="8" rx="4" />
        <rect x="196" y="27.5" width="64" height="64" rx="8" />
        <rect x="12" y="107.5" width="32" height="8" rx="4" />
        <rect x="64" y="107.5" width="32" height="8" rx="4" />
      </g>
      <circle opacity=".24" cx="54" cy="111.5" r="2" />
      <rect x="218" y="49.5" width="20" height="20" rx="4" className="forumLayoutImage" />
      <rect x=".5" y="16" width="271" height="111" rx="11.5" fill="none" stroke="currentColor" strokeOpacity=".3" />
    </>}
  </svg>;
}

export function ForumDefaults({ form, change, disabled }: {
  form: ReturnType<typeof channelSettingsForm>; change: (draft: ChannelDraft) => void; disabled: boolean;
}) {
  return <>
    {form.canEditLayout && <>
      <FormDivider />
      <div className="forumLayout">
        <ControlField label={t("kQvoC/")} description={t("mOSViT")} disabled={disabled}>
          <Select disabled={disabled} aria-label={t("kQvoC/")} value={String(form.layout)}
            options={[{ value: "1", label: t("4HXEZG") }, { value: "2", label: t("8RswJG") }]}
            onChange={(value) => change({ default_forum_layout: Number(value) })} />
        </ControlField>
        <LayoutPreview gallery={form.layout === 2} />
      </div>
      <FormDivider />
    </>}
    {form.canEditSort && <ControlField label={t("gePre2")} description={t("165cVX")} disabled={disabled}>
      <Select disabled={disabled} aria-label={t("gePre2")} value={String(form.sortOrder)}
        options={[{ value: "0", label: t("ElZtzj") }, { value: "1", label: t("w28f3F") }]}
        onChange={(value) => change({ default_sort_order: Number(value) })} />
    </ControlField>}
    <ControlField label={t("Paxaug")} description={t("DqOl8J")} disabled={disabled}>
      <Select<typeof form.tagSetting> disabled={disabled} aria-label={t("Paxaug")} value={form.tagSetting}
        options={[{ value: "match_some", label: t("rQ0ctQ") }, { value: "match_all", label: t("FCXUu0") }]}
        onChange={(default_tag_setting) => change({ default_tag_setting })} />
    </ControlField>
  </>;
}
