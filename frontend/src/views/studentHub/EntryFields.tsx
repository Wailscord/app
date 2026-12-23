import { Field, Select, TextArea, useFieldIds } from "@/components/common";
import { t } from "@/i18n";
import { hubCategories } from "@/stores/actions/hubPresets";

export function EntryFields({ channelId, description, setDescription, category, setCategory, error, disabled }: {
  channelId: string; description: string; setDescription: (value: string) => void;
  category: number; setCategory: (value: number) => void; error?: string; disabled: boolean;
}) {
  const ids = useFieldIds();
  return <div className="hubFields">
    <TextArea label={t("FFFAGt")} value={description} maxLength={200} placeholder={t("VzuITC")} onChange={setDescription} error={error} disabled={disabled} />
    <Field ids={ids} label={t("Olo8FB")} disabled={disabled}>
      <Select aria-label={t("Olo8FB")} placeholder={t("XqMe3N")} value={category ? String(category) : undefined} maxVisibleItems={4} disabled={disabled}
        options={hubCategories(channelId).map(({ value, label }) => ({ value: String(value), label }))} onChange={(value) => setCategory(Number(value))} />
    </Field>
  </div>;
}
