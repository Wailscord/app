import { getLocale, t } from "@/i18n";
import type { FamilyPrice } from "./types";

const wholeUnits = new Set("bif byr clf clp djf gnf isk jpy kmf krw pyg rwf ugx uyi vnd vuv xaf xag xau xba xbb xbc xbd xdr xfu xof xpd xpf xpt xsu xts xua".split(" "));
const thousandths = new Set(["bhd", "iqd", "jod", "kwd", "lyd", "omr", "tnd"]);
const formats = new Map<string, Intl.NumberFormat>();
function digits(currency: string) { return wholeUnits.has(currency) ? 0 : thousandths.has(currency) ? 3 : 2; }
function formatter(currency: string, precision: number) {
  const locale = getLocale(), system = globalThis.navigator?.language;
  const code = locale === "en-US" && (system === "en-CA" || system === "en-AU" || system === "en-NZ");
  const key = `${locale}:${currency}:${code}:${precision}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, {
      style: "currency", currency, currencyDisplay: code ? "code" : "symbol",
      minimumFractionDigits: precision, maximumFractionDigits: precision,
    });
    formats.set(key, format);
  }
  return format;
}

export function familyMoney({ currency, amount }: FamilyPrice, compact = false): string {
  if (currency === "discord_orb") return String(amount);
  const unit = currency.toLowerCase(), precision = digits(unit);
  const text = formatter(unit, precision).format(amount / 10 ** precision);
  return compact && text.length > 5 ? text.replaceAll(/\.00(?=[\s)]|$)/g, "") : text;
}

type Cap = { amount: string | number; currency: string };
const scale = (currency: string) => BigInt(10 ** digits(currency.toLowerCase()));
const maxAmount = (1n << 64n) - 1n;

export function capInput(cap?: Cap | null) {
  return cap ? String(BigInt(cap.amount) / scale(cap.currency)) : "";
}
export function capAmount(draft: string | null, initial: string | undefined, currency: string) {
  if (draft === null) return initial ?? null;
  if (draft === "") return null;
  const units = draft.replace(/^0+(?=\d)/, "");
  if (units.length > 20 || !/^\d+$/.test(units)) return undefined;
  const amount = BigInt(units) * scale(currency);
  return amount <= maxAmount ? String(amount) : undefined;
}
function price(amount: bigint, currency: string, factor: bigint) {
  const fraction = amount % factor;
  if (!fraction) return formatter(currency, 0).format(amount / factor);
  const precision = digits(currency);
  return formatter(currency, precision).format(`${amount}e-${precision}` as `${number}`);
}
export function capDisplay(cap: Cap | null | undefined, spent: number, extended: boolean) {
  if (!cap) return { text: t("YEnpaj") };
  const currency = cap.currency.toLowerCase(), factor = scale(currency), amount = BigInt(cap.amount);
  const monthly = t("AbOLNu", { price: price(amount, currency, factor) });
  if (amount === 0n) return { text: extended ? monthly : "", detail: t(extended ? "04rD6m" : "FUu2b0"), warning: false };
  const remaining = amount - BigInt(spent);
  if (remaining <= 0n) return { text: monthly, detail: t("Q2msVQ"), warning: false };
  if (remaining <= 10n * factor) return { text: monthly, detail: t("+Q+bU1", { amount: price(remaining, currency, factor) }), warning: true };
  return { text: monthly };
}
