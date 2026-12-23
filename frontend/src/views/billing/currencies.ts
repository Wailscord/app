import { t, type MessageKey } from "@/i18n";

const names: Readonly<Record<string, MessageKey>> = {
  brl: "qEyr9g", pln: "eAdNmS", try: "J05KNY", usd: "kJGVtL", aud: "ylmkM5", pen: "sKR+OL", php: "0p6FTm", ars: "GTI3B6",
  cop: "/FnP7L", clp: "TPV/a1", jpy: "QKSoIh", idr: "UBrRGq", vnd: "mEwyko", thb: "9W3Guf", myr: "MOaho3", krw: "20VnAz",
  mxn: "t2RLng", bgn: "EhetGH", czk: "dWTAXT", dkk: "a9hHzp", huf: "abWUUC", ron: "C7WDXG", sek: "Z0ozta", eur: "uhxR+U",
  gbp: "RKkD0b", cad: "efDdLA", rub: "dYiAdi", nok: "+SUW8y",
};

export function currencyOptions(currencies: readonly string[]) {
  return currencies.map((value) => {
    const name = names[value.toLowerCase()];
    return { value, label: `${value.toUpperCase()} - ${name ? t(name) : ""}` };
  });
}

const countryCurrencies = new Map(("EUR AD AQ AT AX BE BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA YT|AED AE|AFN AF" +
  "|XCD AG AI DM GD KN LC MS VC|ALL AL|AMD AM|AOA AO|ARS AR|AUD AU CC CX HM KI NF NR TV|AWG AW|AZN AZ|BAM BA|BBD BB|BDT BD" +
  "|XOF BF BJ CI GW ML NE SN TG|BGN BG|BHD BH|BIF BI|BMD BM|BND BN|BOB BO|BRL BR|BSD BS|BTN BT|NOK BV NO SJ|BWP BW|BYN BY|BZD BZ|CAD CA|CDF CD" +
  "|XAF CF CG CM GA GQ TD|CHF CH LI|NZD CK NU NZ PN TK|CLP CL|CNY CN|COP CO|CRC CR|CUP CU|CVE CV|ANG CW SX|CZK CZ|DJF DJ|DKK DK FO GL|DOP DO" +
  "|DZD DZ|EGP EG|MAD EH MA|ERN ER|ETB ET|FJD FJ|FKP FK|GBP GB GG GS IM JE|GEL GE|GHS GH|GIP GI|GMD GM|GNF GN|GTQ GT|GYD GY|HKD HK|HNL HN|HTG HT" +
  "|HUF HU|IDR ID|ILS IL PS|INR IN|IQD IQ|IRR IR|ISK IS|JMD JM|JOD JO|JPY JP|KES KE|KGS KG|KHR KH|KMF KM|KPW KP|KRW KR|KWD KW|KYD KY|KZT KZ" +
  "|LAK LA|LBP LB|LKR LK|LRD LR|LSL LS|LYD LY|MDL MD|MGA MG|MKD MK|MMK MM|MNT MN|MOP MO|MUR MU|MVR MV|MWK MW|MXN MX|MYR MY|MZN MZ|NAD NA" +
  "|XPF NC PF WF|NGN NG|NIO NI|NPR NP|OMR OM|PAB PA|PEN PE|PGK PG|PHP PH|PKR PK|PLN PL|PYG PY|QAR QA|RON RO|RSD RS|RUB RU|RWF RW|SAR SA|SBD SB" +
  "|SCR SC|SDG SD|SEK SE|SGD SG|SHP SH|SOS SO|SSP SS|SVC SV|SYP SY|SZL SZ|THB TH|TJS TJ|TMT TM|TND TN|TOP TO|TRY TR|TTD TT|TWD TW|TZS TZ|UAH UA" +
  "|UGX UG|UYU UY|UZS UZ|VND VN|VUV VU|WST WS|YER YE|ZAR ZA|ZMW ZM")
  .split("|").flatMap((row) => {
    const [currency, ...countries] = row.split(" ");
    return countries.map((country) => [country, currency.toLowerCase()] as const);
  }));

export const currencyOfCountry = (country: string): string => countryCurrencies.get(country) ?? "usd";
