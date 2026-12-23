import { Field, Switch, useFieldIds } from "@/components/common";

export function EngagementSwitch({ label, description, checked, onChange, disabled }: {
  label: string; description?: string; checked: boolean; onChange(value: boolean): void; disabled: boolean;
}) {
  const ids = useFieldIds();
  return <Field ids={ids} label={label} description={description} disabled={disabled} layout="horizontal">
    <Switch id={ids.controlId} aria-labelledby={ids.labelId} aria-describedby={description ? ids.descriptionId : undefined}
      checked={checked} disabled={disabled} onChange={onChange} />
  </Field>;
}
