import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { api } from "@/stores/actions/messages";
import type { PaymentSource } from "./data";
import type { BillingAddress } from "./provider";

const root = "/users/@me/billing/payment-sources";

export interface SourceEdit { address: BillingAddress; expiresMonth?: number; expiresYear?: number; isDefault: boolean }

export async function updatePaymentSource(session: PrivatePanelSession, id: string, edit: SourceEdit): Promise<PaymentSource> {
  session.assertCurrent();
  const source = await api<PaymentSource>("PATCH", `${root}/${id}`, {
    billing_address: { ...edit.address }, expires_month: edit.expiresMonth, expires_year: edit.expiresYear, default: edit.isDefault,
  });
  session.assertCurrent();
  return source;
}

export async function deletePaymentSource(session: PrivatePanelSession, id: string): Promise<void> {
  session.assertCurrent();
  await api("DELETE", `${root}/${id}`);
  session.assertCurrent();
}

export const readPaymentSource = (session: PrivatePanelSession, id: string) => session.request<PaymentSource>("GET", `${root}/${id}`);

export async function walletBalance(session: PrivatePanelSession, id: string): Promise<{ amount: number; currency: string } | undefined> {
  const { balance, currency } = await session.request<{ balance: number; currency: string }>("GET", `/users/@me/billing/wallet/${id}/information`,
    undefined, { get_history: ["false"] });
  return Number.isSafeInteger(balance) && /^[a-z]{3}$/i.test(currency) ? { amount: balance, currency } : undefined;
}

export function sortSources(sources: readonly PaymentSource[]): PaymentSource[] {
  return sources.toSorted((a, b) => Number(b.default === true) - Number(a.default === true) || a.id.length - b.id.length || (a.id < b.id ? -1 : 1));
}

export function formatExpiration(previous: string, input: string): string {
  const [typedMonth, typedYear = ""] = input.replaceAll(/[^0-9/]/g, "").split("/");
  const month = Number.parseInt(typedMonth, 10) > 12 ? typedMonth.slice(0, 1) : typedMonth;
  const separator = Number.parseInt(month, 10) > 1 || month.length === 2 || typedYear ? "/" : "";
  const next = `${month}${separator}${typedYear.slice(0, 2)}`;
  if (next !== previous) return next;
  if (next.length <= 3 && next.includes("/") && !input.includes("/")) return next.replace("/", "");
  return input.includes("/") && !next.includes("/") ? `${next}/` : next;
}

export function parseExpiration(value: string, now = new Date()): { month: number; year: number } | undefined {
  const match = /^(\d{1,2})\/(\d{1,2})$/.exec(value);
  const month = Number(match?.[1]), year = 2000 + Number(match?.[2]);
  if (!match || month < 1 || month > 12 || new Date(year, month) <= now) return;
  return { month, year };
}
