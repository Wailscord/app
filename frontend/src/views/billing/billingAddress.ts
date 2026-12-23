import { t, type MessageKey } from "@/i18n";
import type { BillingAddress } from "./provider";

export type AddressField = keyof BillingAddress;
export type AddressErrors = Partial<Record<AddressField, string>>;
export type AddressMode = "create" | "edit";
export type AddressLayout = "modalUS" | "modalInternational" | "modalUSWithName" | "modalInternationalWithName" |
  "settingsUS" | "settingsInternational" | "settingsInternationalWithoutName";

export const emptyAddress: Readonly<BillingAddress> = { name: "", line_1: "", line_2: "", city: "", state: "", postal_code: "", country: "" };

const regionNames: Readonly<Record<string, string>> = {
  CA: "Alberta=AB|British Columbia=BC|Manitoba=MB|New Brunswick=NB|Newfoundland and Labrador=NL|Nova Scotia=NS|Ontario=ON|" +
    "Prince Edward Island=PE|Quebec=QC|Saskatchewan=SK|Northwest Territories=NT|Nunavut=NU|Yukon=YT",
  US: "Alabama=AL|Alaska=AK|American Samoa=AS|Arizona=AZ|Arkansas=AR|Armed Forces: Americas=AA|Armed Forces: Europe=AE|" +
    "Armed Forces: Pacific=AP|California=CA|Colorado=CO|Connecticut=CT|Delaware=DE|District Of Columbia=DC|" +
    "Federated States Of Micronesia=FM|Florida=FL|Georgia=GA|Guam=GU|Hawaii=HI|Idaho=ID|Illinois=IL|Indiana=IN|Iowa=IA|" +
    "Kansas=KS|Kentucky=KY|Louisiana=LA|Maine=ME|Marshall Islands=MH|Maryland=MD|Massachusetts=MA|Michigan=MI|Minnesota=MN|" +
    "Mississippi=MS|Missouri=MO|Montana=MT|Nebraska=NE|Nevada=NV|New Hampshire=NH|New Jersey=NJ|New Mexico=NM|New York=NY|" +
    "North Carolina=NC|North Dakota=ND|Northern Mariana Islands=MP|Ohio=OH|Oklahoma=OK|Oregon=OR|Palau=PW|Pennsylvania=PA|" +
    "Puerto Rico=PR|Rhode Island=RI|South Carolina=SC|South Dakota=SD|Tennessee=TN|Texas=TX|Utah=UT|Vermont=VT|" +
    "Virgin Islands=VI|Virginia=VA|Washington=WA|West Virginia=WV|Wisconsin=WI|Wyoming=WY",
};

export function regionOptions(country: string): { value: string; label: string }[] | undefined {
  return regionNames[country]?.split("|").map((row) => {
    const [label, value] = row.split("=");
    return { label, value };
  });
}

const noPostalCode = new Set(("AE AG AN AO AW BF BI BJ BM BO BQ BS BW BZ CD CF CG CI CK CM CW DJ DM ER FJ GA GD GH GM GQ GY HK HM IE JM KE KI KM KN KP " +
  "LY ML MO MR MW NA NR NU QA RW SB SC SL SR ST SX SY TD TF TG TK TL TO TV UG VU YE ZA ZW").split(" "));

const noPostalCodeOnCreate = new Set("AZ BV ID LC MS PA PS SA SS SV TT WS".split(" "));
const optionalCityOnCreate = new Set("AE GI KY MO NR PR SG".split(" "));

function postalCodeError(country: string, value: string, mode: AddressMode): MessageKey | undefined {
  if (country === "US") {
    if (!value) return "iXID+2";
    if (value.length !== 5) return "+zjAbg";
    return /^\d{5}$/.test(value) ? undefined : "CuZPea";
  }
  return value || noPostalCode.has(country) || mode === "create" && noPostalCodeOnCreate.has(country) ? undefined : "LRlhb1";
}

export function addressErrors(address: BillingAddress, mode: AddressMode): AddressErrors {
  const keys: Partial<Record<AddressField, MessageKey>> = {
    name: mode === "edit" && !address.name ? "KU5mWF" : undefined,
    country: address.country ? undefined : "+bm+zE",
    line_1: address.line_1 ? undefined : "6HMkB4",
    city: address.city || mode === "create" && optionalCityOnCreate.has(address.country) ? undefined : "kOrBmU",
    postal_code: postalCodeError(address.country, address.postal_code, mode),
    state: address.state ? undefined : address.country === "US" ? "RIaPdF" : address.country === "CA" ? "PsJCcj" : undefined,
  };
  const errors: AddressErrors = {};
  for (const [field, key] of Object.entries(keys)) if (key) errors[field as AddressField] = t(key);
  return errors;
}

export function addressValid(address: BillingAddress, mode: AddressMode = "create"): boolean {
  return Object.keys(addressErrors(address, mode)).length === 0;
}

const namedEarlier = new Set([1, 2, 5, 15]);

export function enrollmentLayout(type: number, locale: string): AddressLayout {
  if (type === 11 || type === 17) return "modalUSWithName";
  if (namedEarlier.has(type)) return locale === "en-US" ? "modalUS" : "modalInternational";
  return locale === "en-US" ? "modalUSWithName" : "modalInternationalWithName";
}

export function savedSourceLayout(type: number, country: string | undefined): AddressLayout {
  if (country === "US" && (type === 1 || type === 11)) return "settingsUS";
  return type === 1 ? "settingsInternational" : "settingsInternationalWithoutName";
}
