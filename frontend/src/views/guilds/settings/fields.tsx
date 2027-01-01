import { useRef, type ReactNode } from "react";
import { Button, Field, InputWrapper, Text, useFieldIds, type FieldProps } from "@/components/common";
import { CircleInformationIcon, UploadIcon } from "@/icons";
import "./fields.css";

export function Fieldset({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }) {
  return <fieldset className="serverFieldset">
    <Text tag="legend" variant="body-lg/medium" color="text-strong">{title}</Text>
    {description != null && <Text variant="body-sm/normal">{description}</Text>}
    <div className="serverFieldsetBody">{children}</div>
  </fieldset>;
}

export function InfoBox({ children }: { children: ReactNode }) {
  return <div className="serverInfoBox"><CircleInformationIcon size="custom" width={24} height={24} /><Text variant="body-xs/medium">{children}</Text></div>;
}

export function ControlField(props: Omit<FieldProps, "ids">) {
  const ids = useFieldIds();
  return <Field {...props} ids={ids} />;
}

interface FileFieldProps {
  label: string;
  name?: string;
  placeholder: string;
  button: string;
  accept: string;
  disabled?: boolean;
  choose(file: File): void;
}

export function FileField({ label, name, placeholder, button, accept, disabled, choose }: FileFieldProps) {
  const ids = useFieldIds(), picker = useRef<HTMLInputElement>(null);
  return <Field ids={ids} label={label} required disabled={disabled}>
    <InputWrapper disabled={disabled} className="fileField">
      <UploadIcon size="sm" />
      <Text variant="body-md/normal" color={name ? "text-default" : "text-muted"} lineClamp={1}>{name || placeholder}</Text>
      <Button variant="secondary" size="small" aria-hidden tabIndex={-1}>{button}</Button>
      <button id={ids.controlId} type="button" className="fileFieldChoose wc-focus-ring" disabled={disabled} aria-label={`${label}: ${name || placeholder}`} onClick={() => picker.current?.click()} />
      <input hidden ref={picker} type="file" accept={accept} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) choose(file);
      }} />
    </InputWrapper>
  </Field>;
}
