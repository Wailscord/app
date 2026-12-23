import { describe, expect, test, vi } from "vitest";
import type { CreatorPanelProps } from "./serverCreator";
import {
  canRemoveMonetization, changePaymentTeam, eligiblePaymentTeams, hasUnsettledPayments,
  paymentOverview, paymentPeriods, paymentStatus, paymentSummary, type PaymentGroup,
} from "./serverCreatorPayments";

function group(patch: Partial<PaymentGroup> = {}): PaymentGroup {
  return { grouping_id: "70", user_id: "40", amount: 1500, payments_count: 2, purchase_count: 3,
    period_starting_at: "2026-01-01T00:00:00Z", period_ending_at: "2026-01-31T23:59:59Z", status: 1, ...patch };
}

function ownerPanel() {
  const request = vi.fn();
  const props: CreatorPanelProps = {
    section: "subscriptions", guild: { id: "10", name: "Community", icon: null, owner_id: "20", features: [], roles: [], emojis: [] },
    groups: [], products: [], trials: [], settings: {}, busy: false, readOnly: false,
    session: { account: "20", assertCurrent: vi.fn(), request },
    application: { id: "30", guild_id: "10", type: 4, team: { id: "40", name: "Studio" } },
    onState: vi.fn(), update: vi.fn(), reload: vi.fn(),
  };
  return { props, request };
}

describe("monthly payout history", () => {
  test("separates teams, buckets timestamps in UTC and merges split groups using the latest settlement", () => {
    const periods = paymentPeriods([
      group({ status: 2, payout: { status: 2 }, period_starting_at: "2026-01-16T00:00:00Z" }),
      group({ period_starting_at: "2025-12-31T23:00:00-03:00", period_ending_at: "2026-01-15T23:59:59Z", amount: 200 }),
      group({ user_id: "41", amount: 9000 }),
      group({ grouping_id: "71", amount: 0, status: 3 }),
      group({ grouping_id: "72", amount: -200, status: 3 }),
      group({ period_starting_at: "2025-11-15T00:00:00Z", amount: 1000 }),
    ], "40");
    expect(periods.map((row) => row.month)).toEqual([Date.UTC(2026, 0), Date.UTC(2025, 10)]);
    expect(periods[0].lines.get("70")).toMatchObject({ amount: 1700, purchases: 6 });
    expect(periods[0].lines.has("71")).toBe(false);
    expect(paymentStatus(periods[0])).toBe("paid");
    expect(paymentSummary(periods, new Date("2026-01-01T00:00:00Z"))).toMatchObject({ revenue: 1500, change: 0.5, paymentsChange: 4 });
  });

  test("a missing current month or zero previous earnings do not produce a revenue trend", () => {
    const periods = paymentPeriods([group(), group({ period_starting_at: "2025-12-01T00:00:00Z", amount: 0 })]);
    expect(paymentSummary(periods, new Date("2026-01-01T00:00:00Z")).change).toBeUndefined();
    const future = paymentSummary(periods, new Date("2026-02-01T00:00:00Z"));
    expect(future.current).toBeUndefined();
    expect(future.revenue).toBe(0);
    expect(future.paymentsChange).toBeUndefined();
  });

  test("open groups without a closing date stay pending instead of inventing a payout date", () => {
    const [period] = paymentPeriods([group({ period_ending_at: null })]);
    expect(paymentStatus(period)).toBe("pending");
    expect(hasUnsettledPayments([period])).toBe(true);
  });

  test("seized and deferred groups have distinct labels, and unsettled secondary listings prevent removal", () => {
    expect(paymentStatus(paymentPeriods([group({ status: 4, deferral_reasons: [5] })])[0])).toBe("canceled");
    expect(paymentStatus(paymentPeriods([group({ status: 4, deferral_reasons: [1] })])[0])).toBe("deferred");
    const periods = paymentPeriods([group({ status: 2, payout: { status: 2 } }), group({ grouping_id: "72", status: 4 })]);
    expect(hasUnsettledPayments(periods)).toBe(true);
  });
});

describe("owner actions", () => {
  test("no request for another owner or guild application", async () => {
    const { props, request } = ownerPanel();
    await expect(paymentOverview({ ...props, guild: { ...props.guild, owner_id: "99" } })).rejects.toMatchObject({ name: "AbortError" });
    await expect(paymentOverview({ ...props, guild: { ...props.guild, id: "99" } })).rejects.toMatchObject({ name: "AbortError" });
    expect(request).not.toHaveBeenCalled();
  });

  test("blocked teams and non-admin memberships cannot enable payments", () => {
    const team = { name: "Studio", payout_account_status: 4, owner_user_id: "20", members: [] };
    const options = eligiblePaymentTeams([
      { ...team, id: "1" }, { ...team, id: "2", payout_account_status: 5 },
      { ...team, id: "3", owner_user_id: "21", members: [{ user: { id: "20" }, role: "admin" }] },
      { ...team, id: "4", owner_user_id: "21", members: [{ user: { id: "20" }, role: "developer" }] },
    ], "20");
    expect(options.map((entry) => entry.id)).toEqual(["1", "3"]);
  });

  test("team transfer loses authority when the selection changes during a challenge", async () => {
    const { props, request } = ownerPanel();
    let selected = "41";
    request.mockImplementationOnce(async (_method, _path, _body, _query, check) => {
      selected = "42";
      check();
    });
    await expect(changePaymentTeam(props, { action: "transfer", teamId: selected }, () => selected === "41"))
      .rejects.toMatchObject({ name: "AbortError" });
  });

  test("unloaded products or pending product payouts prevent disabling subscriptions", async () => {
    const { props, request } = ownerPanel();
    request.mockResolvedValueOnce({ listings: [{ published: false }] });
    expect(await canRemoveMonetization(props, [])).toBe(false);
    request.mockResolvedValueOnce({ listings: [] }).mockResolvedValueOnce([group()]);
    expect(await canRemoveMonetization(props, [])).toBe(false);
    request.mockResolvedValueOnce({ listings: [] }).mockResolvedValueOnce([]);
    expect(await canRemoveMonetization(props, [])).toBe(true);
  });
});
