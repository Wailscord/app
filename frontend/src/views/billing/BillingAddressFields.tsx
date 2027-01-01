import { useEffect, useState, type HTMLAttributes, type ReactNode } from "react";
import { Field, TextInput, useFieldIds } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import { getLocale, t, type MessageKey } from "@/i18n";
import { useCurrentUser } from "@/stores/user";
import countries from "../settings/accountCredentialsCountries.json";
import { addressErrors, addressValid, regionOptions, type AddressErrors, type AddressField, type AddressLayout, type AddressMode } from "./billingAddress";
import type { BillingAddress } from "./provider";
import "./billing.css";

const rows: Record<AddressLayout, readonly (readonly AddressField[])[]> = {
  modalUS: [["country"], ["line_1"], ["line_2"], ["city"], ["state", "postal_code"]],
  modalInternational: [["country"], ["line_1"], ["line_2"], ["city"], ["state"], ["postal_code"]],
  modalUSWithName: [["country"], ["name"], ["line_1"], ["line_2"], ["city"], ["state", "postal_code"]],
  modalInternationalWithName: [["country"], ["name"], ["line_1"], ["line_2"], ["city"], ["state"], ["postal_code"]],
  settingsUS: [["name"], ["line_1", "line_2"], ["city", "state", "postal_code"], ["country"]],
  settingsInternational: [["name"], ["line_1", "line_2"], ["city"], ["state", "postal_code"], ["country"]],
  settingsInternationalWithoutName: [["line_1", "line_2"], ["city"], ["state", "postal_code"], ["country"]],
};
const settingsWidth: Record<AddressField, number> = { name: 60, country: 75, line_1: 60, line_2: 40, city: 50, state: 25, postal_code: 25 };
function fieldWidth(field: AddressField, layout: AddressLayout): number {
  if (layout.startsWith("modal")) return (field === "state" || field === "postal_code") && layout.startsWith("modalUS") ? 50 : 100;
  if (layout === "settingsInternational") return field === "city" ? 60 : field === "state" || field === "postal_code" ? 30 : settingsWidth[field];
  return settingsWidth[field];
}
const allCountries = countries.map((country) => country.alpha2).filter((code) => code !== "KP" && code !== "SY");
const autoComplete: Record<AddressField, string> = {
  name: "name", line_1: "address-line1", line_2: "address-line2", city: "address-level2", state: "address-level1",
  postal_code: "postal-code", country: "country",
};

function fieldText(field: AddressField, country: string): { label: MessageKey; placeholder?: MessageKey } {
  switch (field) {
    case "name": return { label: "vyuULb" };
    case "country": return { label: "eDdrAD" };
    case "line_1": return { label: "x0beVT", placeholder: "ynII/6" };
    case "line_2": return { label: "i2Z0gI", placeholder: "fKLoNo" };
    case "city": return { label: "bUSWlw", placeholder: "5rRx31" };
    case "state": return { label: country === "US" ? "PNfx5f" : country === "CA" ? "7A/tE0" : "w0xG2u" };
    case "postal_code":
      if (country === "US") return { label: "/95CeM", placeholder: "9xLNmi" };
      return { label: "mfpJ9m", placeholder: country === "CA" ? "Nc4Rzt" : undefined };
  }
}

function PickerField({ label, helperText, error, value, options, disabled, onChange }: {
  label: string; helperText?: ReactNode; error?: string; value: string; options: { value: string; label: string }[];
  disabled: boolean; onChange(value: string): void;
}) {
  const ids = useFieldIds();
  const search = (query: string) => {
    const text = query.trim().toLowerCase();
    return text ? options.filter((option) => option.label.toLowerCase().includes(text)) : options;
  };
  return <Field ids={ids} label={label} helperText={helperText} error={error} disabled={disabled}>
    <SearchableSelect label={label} value={value} text={options.find((option) => option.value === value)?.label ?? ""}
      options={search} onChange={onChange} disabled={disabled} maxVisibleItems={8} />
  </Field>;
}

function useCountryOptions(allowed: readonly string[] | undefined) {
  const names = new Intl.DisplayNames([getLocale()], { type: "region" });
  return (allowed?.length ? allCountries.filter((code) => allowed.includes(code)) : allCountries)
    .map((value) => ({ value, label: names.of(value) ?? value }));
}

export function BillingAddressFields({ address, onChange, disabled, countries: allowed, layout = "modalUS", mode = "create", onValid }: {
  address: BillingAddress; onChange: (address: BillingAddress, dirty: true) => void; disabled: boolean; countries?: readonly string[];
  layout?: AddressLayout; mode?: AddressMode; onValid?: (valid: boolean) => void;
}) {
  const [dirty, setDirty] = useState<ReadonlySet<AddressField>>(new Set());
  const [errors, setErrors] = useState<AddressErrors>({});
  const locked = useCurrentUser()?.store_country?.is_locked === true;
  const options = useCountryOptions(allowed);
  const valid = addressValid(address, mode);
  useEffect(() => { onValid?.(valid); }, [valid, onValid]);
  const change = (field: AddressField, value: string) => {
    setDirty(new Set(dirty).add(field));
    setErrors({ ...errors, [field]: undefined });
    onChange({ ...address, [field]: value }, true);
  };
  const blur: HTMLAttributes<HTMLElement>["onBlur"] = () => {
    const found = addressErrors(address, mode);
    setErrors(Object.fromEntries(Object.entries(found).filter(([field]) => dirty.has(field as AddressField))));
  };
  const input = (field: AddressField) => {
    const { label, placeholder } = fieldText(field, address.country);
    const regions = field === "state" ? regionOptions(address.country) : undefined;
    const value = address[field];
    if (field === "country") return <PickerField label={t(label)} error={errors.country} value={value} options={options}
      helperText={locked && layout.startsWith("modal") ? t("Pg2hU0") : undefined} disabled={disabled || mode === "edit" || options.length === 1}
      onChange={(next) => change(field, next)} />;
    if (regions && (!value || regions.some((region) => region.value === value))) return <PickerField label={t(label)}
      error={errors.state} value={value} options={regions} disabled={disabled} onChange={(next) => change(field, next)} />;
    return <TextInput name={field} label={t(label)} placeholder={placeholder && t(placeholder)} value={value} error={errors[field]}
      autoComplete={autoComplete[field]} disabled={disabled} onChange={(next) => change(field, next)} />;
  };
  return <div className="billingAddress" data-layout={layout} onBlur={blur}>
    {rows[layout].map((fields) => <div key={fields[0]} className="billingAddressRow">{fields.map((field) => <div key={field} style={{ width: `${fieldWidth(field, layout)}%` }}>{input(field)}</div>)}</div>)}
  </div>;
}
