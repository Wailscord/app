import type { PaymentSource } from "@/views/billing/data";
import type { PaymentSourceContext } from "@/views/billing/enrollment";
import { ROLE_SUBSCRIPTION_FIXTURE } from "./roleSubscriptions";

export type MockEnrollmentOutcome = "approved" | "canceled" | "declined" | "pending";
export interface MockEnrollmentToken { type: number; outcome: MockEnrollmentOutcome; bank?: string; source?: PaymentSource }
export interface MockEnrollmentRedirect { type: number; source: PaymentSource; completed: boolean }
export interface PaymentEnrollmentMockState {
  context: PaymentSourceContext;
  sequence: number;
  tokens: Map<string, MockEnrollmentToken>;
  bridges: Map<string, number>;
  redirects: Map<string, MockEnrollmentRedirect>;
  giftCards: Map<string, { amount: number; currency: string; redeemed: boolean }>;
}

export function paymentSourcesFixture(): PaymentSource[] {
  return [{ id: ROLE_SUBSCRIPTION_FIXTURE.paymentSource, type: 1, payment_gateway: 1, brand: "Mock Visa", last_4: "4242", default: true, expires_month: 8, expires_year: 2030,
    billing_address: { name: "Wumpus", line_1: "1 Mock Street", city: "San Francisco", state: "CA", postal_code: "94107", country: "US" } }];
}

export function paymentEnrollmentMockState(): PaymentEnrollmentMockState {
  return {
    context: { store_country: "US", allowed_payment_source_types: [1, 2, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 20],
      allowed_billing_address_countries: ["US", "CA", "DE", "AT", "BE", "NL", "PL", "BR", "PH", "MY", "VN", "ID", "KR"] },
    sequence: 50_000, tokens: new Map(), bridges: new Map(), redirects: new Map(),
    giftCards: new Map([["MOCKGIFTCARD", { amount: 2500, currency: "usd", redeemed: false }]]),
  };
}
