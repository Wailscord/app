import { create } from "zustand";
import { readJSON, writeJSON } from "@/stores/core";
import countries from "@/views/settings/accountCredentialsCountries.json";

export interface PhoneCountry {
  alpha2: string;
  name: string;
  code: string;
}

export const phoneCountries: PhoneCountry[] = countries.flatMap(({ alpha2, name, codes }) => codes.map((code) => ({ alpha2, name, code })));

const storageKey = "wailscord-phone-country";
const usePhoneStore = create<{ chosen: string | null; located: string | null }>(() => ({ chosen: readJSON<string | null>(storageKey, null), located: null }));

export function locatePhone(alpha2: string | null | undefined) {
  if (alpha2) usePhoneStore.setState({ located: alpha2 });
}

export function choosePhoneCountry({ alpha2, code }: PhoneCountry) {
  usePhoneStore.setState({ chosen: `${alpha2} ${code}` });
  writeJSON(storageKey, `${alpha2} ${code}`);
}

export function usePhoneCountry(): PhoneCountry {
  const { chosen, located } = usePhoneStore();
  return phoneCountries.find(({ alpha2, code }) => `${alpha2} ${code}` === chosen) ??
    phoneCountries.find(({ alpha2 }) => alpha2 === (located ?? "US")) ?? phoneCountries[0];
}

export function isLocalPhone(login: string) {
  return login.length >= 3 && /^[-() \d]+$/.test(login);
}

export function fullLogin(login: string, country: PhoneCountry) {
  return isLocalPhone(login) ? country.code.split(" ")[0] + login : login;
}
