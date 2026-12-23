import { snowflake } from "@/utils/snowflake";
import type { PrivatePanelSession } from "./privatePanelSession";
import type { CreatorApplication, CreatorPanelProps } from "./serverCreator";

export const creatorTeamsUrl = "https://discord.com/developers/teams";

export interface PaymentTeam {
  id: string;
  name: string;
  owner_user_id: string;
  payout_account_status: number | null;
  members: { user: { id: string }; role: string }[];
}

export async function paymentTeams(session: PrivatePanelSession): Promise<PaymentTeam[]> {
  const teams = await session.request<PaymentTeam[]>("GET", "/teams", undefined, { include_payout_account_status: ["true"] });
  return teams.map(({ id, name, owner_user_id, payout_account_status, members }) => {
    if (!snowflake(id) || typeof name !== "string") throw new Error("Invalid payment team");
    return { id, name, owner_user_id, payout_account_status, members: members.map(({ user, role }) => ({ user: { id: user.id }, role })) };
  });
}

export function eligiblePaymentTeams(teams: PaymentTeam[], account: string) {
  return teams.filter((team) => team.payout_account_status !== 5 && (team.owner_user_id === account ||
    team.members.some((member) => member.user.id === account && member.role === "admin")));
}

export interface PaymentGroup {
  grouping_id: string;
  user_id: string;
  period_starting_at: string;
  period_ending_at?: string | null;
  status: number;
  amount: number;
  payments_count: number;
  purchase_count?: number;
  deferral_reasons?: number[] | null;
  payout?: { status: number } | null;
}

interface PeriodLine {
  amount: number;
  purchases: number;
  end?: number;
  status: number;
  payoutStatus?: number;
  seized: boolean;
}

export interface PaymentPeriod {
  month: number;
  amount: number;
  payments: number;
  lines: Map<string, PeriodLine>;
}

export interface PaymentOverview {
  periods: PaymentPeriod[];
  counts?: Record<string, number>;
}

function monthStart(date: Date) {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

export function paymentPeriods(groups: PaymentGroup[], teamId?: string) {
  const periods = new Map<number, PaymentPeriod>();
  for (const group of groups) {
    if (teamId && group.user_id !== teamId || group.status === 3 && group.amount === 0) continue;
    const month = monthStart(new Date(group.period_starting_at));
    const end = group.period_ending_at == null ? undefined : Date.parse(group.period_ending_at);
    if (!snowflake(group.grouping_id) || !Number.isFinite(month) || end != null && !Number.isFinite(end) ||
        !Number.isSafeInteger(group.amount) || !Number.isSafeInteger(group.payments_count) ||
        !Number.isSafeInteger(group.purchase_count ?? 0) || !Number.isInteger(group.status)) throw new Error("Invalid payout group");
    let period = periods.get(month);
    if (!period) {
      period = { month, amount: 0, payments: 0, lines: new Map() };
      periods.set(month, period);
    }
    period.amount += group.amount;
    period.payments += group.payments_count;
    let line = period.lines.get(group.grouping_id);
    if (!line || end != null && (line.end == null || end > line.end)) {
      line = { end, amount: line?.amount ?? 0, purchases: line?.purchases ?? 0,
        status: group.status, payoutStatus: group.payout?.status, seized: group.deferral_reasons?.includes(5) === true };
      period.lines.set(group.grouping_id, line);
    }
    line.amount += group.amount;
    line.purchases += group.purchase_count ?? 0;
  }
  return [...periods.values()].sort((a, b) => b.month - a.month);
}

export function paymentSummary(periods: PaymentPeriod[], now = new Date()) {
  const month = monthStart(now);
  const index = periods.findIndex((period) => period.month === month);
  const current = periods[index];
  const previous = periods[index + 1];
  return {
    current,
    revenue: current?.amount ?? 0,
    change: current && previous && previous.amount > 0 ? current.amount / previous.amount - 1 : undefined,
    paymentsChange: current && previous ? current.payments - previous.payments : undefined,
  };
}

export function paymentStatus(period: PaymentPeriod) {
  const line = period.lines.values().next().value;
  if (!line) return;
  if (line.status === 3 || line.status === 4 && line.seized) return "canceled";
  if (line.status === 4) return "deferred";
  if (line.status !== 1) {
    switch (line.payoutStatus) {
      case 2: return "paid";
      case 6: return "canceled";
      case 7: return "deferred";
      case 10: return "rejected";
      case 11: return "review";
      case 1: case 3: case 4: case 5: case 8: case 9: case 12: case 13: break;
      default: return;
    }
  }
  if (line.end == null) return line.status === 1 ? "pending" : "scheduled";
  const scheduled = new Date(line.end);
  scheduled.setDate(scheduled.getDate() + 15);
  return scheduled;
}

export function hasUnsettledPayments(periods: PaymentPeriod[]) {
  for (const period of periods) {
    for (const line of period.lines.values()) if (line.status === 1 || line.status === 4) return true;
  }
  return false;
}

function assertOwner({ session, guild, application }: CreatorPanelProps) {
  session.assertCurrent();
  if (session.account !== guild.owner_id || !snowflake(guild.id) || application && (application.type !== 4 ||
      application.guild_id !== guild.id || !snowflake(application.id) || application.team && !snowflake(application.team.id))) {
    throw new DOMException("Payment access changed", "AbortError");
  }
}

async function payouts(session: PrivatePanelSession, app: CreatorApplication, products: boolean) {
  const groups = await session.request<PaymentGroup[]>("GET", `/applications/${app.id}/payment-payout-groups`, undefined,
    { grouping_type: [products ? "guild_product" : "server_role_subscription"] });
  return paymentPeriods(groups, app.team?.id);
}

export async function paymentOverview(props: CreatorPanelProps): Promise<PaymentOverview> {
  assertOwner(props);
  const { application, session, section, guild } = props;
  const products = section === "products";
  const [periods, counts] = await Promise.all([
    application ? payouts(session, application, products) : [],
    application && !products ? session.request<Record<string, number>>("GET", `/guilds/${guild.id}/roles/member-counts`) : undefined,
  ]);
  return { periods, counts };
}

export async function canRemoveMonetization(props: CreatorPanelProps, periods: PaymentPeriod[]) {
  const { application, session, guild, section } = props;
  if (props.readOnly || props.groups.some((group) => group.subscription_listings.length) || props.products.length ||
      hasUnsettledPayments(periods)) return false;
  assertOwner(props);
  if (section !== "products") {
    const result = await session.request<{ listings: unknown[] }>("GET", `/guilds/${guild.id}/products/listings`);
    if (result.listings.length !== 0) return false;
  }
  return !application || !hasUnsettledPayments(await payouts(session, application, section !== "products"));
}

export type PaymentChange = { action: "enable" | "transfer"; teamId: string } | { action: "remove" };

export function changePaymentTeam(props: CreatorPanelProps, change: PaymentChange, current: () => boolean) {
  const { session, guild, application } = props;
  function check() {
    assertOwner(props);
    if (props.readOnly || !current()) throw new DOMException("Payment settings changed", "AbortError");
  }
  check();
  if (change.action === "remove") {
    return session.request("POST", `/guilds/${guild.id}/creator-monetization/remove-monetization`, {}, undefined, check);
  }
  if (!snowflake(change.teamId) || change.teamId === application?.team?.id) throw new Error("Invalid payment team");
  if (change.action === "enable" && !application) {
    return session.request("POST", "/applications", { name: `guildcr${guild.id}`, type: 4, guild_id: guild.id, team_id: change.teamId }, undefined, check);
  }
  if (change.action !== "transfer" || !application) throw new Error("Payment application changed");
  return session.request("POST", `/applications/${application.id}/transfer`, { team_id: change.teamId }, undefined, check);
}
