import { useMemo, useState } from "react";
import { Popout, SearchBar, Text, TextInput } from "@/components/common";
import { t, useLocale } from "@/i18n";
import { fuzzy } from "@/utils/fuzzy";
import { choosePhoneCountry, isLocalPhone, phoneCountries, usePhoneCountry } from "./phone";

function CountryList({ close }: { close: () => void }) {
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const options = useMemo(() => {
    const names = new Intl.DisplayNames(locale, { type: "region" });
    return phoneCountries.map((country) => ({ country, label: names.of(country.alpha2) ?? country.name }));
  }, [locale]);
  const needle = query.toLowerCase();
  const matches = needle ? options.filter(({ country, label }) => fuzzy(needle, country.name.toLowerCase()) || fuzzy(needle, label.toLowerCase())) : options;
  return <div className="phoneCountries">
    <SearchBar query={query} onChange={setQuery} autoFocus placeholder={t("hGOODh")} />
    <div className="phoneCountryList scroller-base scroller-thin">
      {matches.length === 0 && <Text className="phoneCountryEmpty" variant="body-sm/normal">{t("PoWNfe")}</Text>}
      {matches.map(({ country, label }) => <button key={`${country.alpha2}${country.code}`} type="button" className="phoneCountry wc-focus-ring"
        onClick={() => { choosePhoneCountry(country); close(); }}>
        <span className="phoneCountryName">{label}</span><span className="phoneCountryCode">{country.code}</span>
      </button>)}
    </div>
  </div>;
}

export interface LoginInputProps {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}

export function LoginInput({ value, onChange, error, disabled, autoFocus }: LoginInputProps) {
  const { alpha2, code } = usePhoneCountry();
  const prefix = isLocalPhone(value) ? <Popout position="top" align="left" renderPopout={({ closePopout }) => <CountryList close={closePopout} />}>
    <button type="button" className="phonePrefix wc-focus-ring" disabled={disabled}>{alpha2} {code.split(" ")[0]}</button>
  </Popout> : undefined;
  return <TextInput className="loginInput" label={t("tUjnxr")} required disabled={disabled} value={value} onChange={onChange} error={error} prefix={prefix}
    autoComplete="username webauthn" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus={autoFocus} name="email" />;
}
