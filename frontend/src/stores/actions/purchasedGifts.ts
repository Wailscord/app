import { createStore, type StoreApi } from "zustand/vanilla";
import { t } from "@/i18n";
import { compareIds, snowflake } from "@/utils/snowflake";
import { revokeChatGift } from "../chatGifts";
import type { PrivatePanelSession } from "./privatePanelSession";

const codesPath = "/users/@me/entitlements/gift-codes";
const blackFriday = "775514091874680832";
const stickers = "845031178288889946";
const nitroYear = "511651885459963904";
const nitroGiftMonth = "1557530423154966550";
const nitroGiftYear = "1557530423154966551";
const lastSync = new WeakMap<PrivatePanelSession, number>();

interface SKU {
  id: string;
  name: string | { default: string };
  application_id?: string;
  application?: { id: string; name: string; icon?: string; splash?: string };
  product_line?: number;
  thumbnail_asset_id?: string;
  tenant_metadata?: { social_layer?: { card_image_asset_id?: string; card_background_image_asset_id?: string } };
}

interface Entitlement {
  id: string;
  sku_id: string;
  sku?: SKU;
  user_id?: string;
  deleted?: boolean;
  consumed?: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
  gift_code_batch_id?: string | null;
  gift_style?: number | null;
  subscription_plan?: { id: string; name: string; interval: number; interval_count: number; sku_id?: string } | null;
}

interface Subscription {
  id: string;
  type: number;
  status: number;
  canceled_at?: string | null;
  current_period_end: string;
  items: { plan_id: string }[];
  gift_subscription?: {
    status: number;
    recipient_user_id?: string | null;
    initial_entitlement_id?: string | null;
    initial_gift_code?: string | null;
    acceptance_expires_at: string;
  } | null;
}

interface Code {
  code: string;
  user?: { id: string };
  sku_id: string;
  subscription_plan?: { id: string } | null;
  subscription_plan_id?: string | null;
  gift_style?: number | null;
  gift_subscription_agreement?: unknown;
  expires_at?: string | null;
  uses: number;
  max_uses: number;
  redeemed?: boolean;
  revoked?: boolean;
}

interface Copy {
  start: number | null;
  end: number | null;
}

export interface GiftGroup {
  title: string;
  skuId: string;
  planId: string | null;
  style: number | null;
  copies: Copy[];
  product?: {
    applicationId: string | undefined;
    applicationName: string | undefined;
    icon: string | undefined;
    splash: string | undefined;
    social: boolean;
    image: string | undefined;
    background: string | undefined;
  };
  pendingId?: string;
  source?: GiftCodeSource;
}

export type GiftSubscription = { id: string; title: string } & (
  | { kind: "pending"; expiresAt: number; group?: GiftGroup }
  | { kind: "active" | "canceled" | "payment_failed"; recipientId?: string; renewsAt: number | null }
);

export interface GiftLink {
  key: number;
  url: string;
  expiresAt: number | null;
  revocable: boolean;
  style: number | null;
  pendingId?: string;
  maxUses: number;
}

interface LinkState {
  status: "unloaded" | "loading" | "ready" | "failed" | "creating" | "revoking";
  links: GiftLink[];
}

interface GiftCodeSource {
  state: StoreApi<LinkState>;
  load(): Promise<void>;
  change(group: GiftGroup, revoke?: GiftLink): Promise<void>;
  claimed(code: string, uses: number): void;
}

export interface PurchasedGiftInventory {
  groups: GiftGroup[];
  batches: GiftGroup[];
  subscriptions: GiftSubscription[];
  claimed(code: string, uses: number): void;
}

function invalid(): never {
  throw new Error("Invalid gift inventory response");
}

function timestamp(value: string) {
  if (typeof value !== "string") invalid();
  const time = Date.parse(value);
  if (!Number.isFinite(time)) invalid();
  return time;
}

function validCode(value: unknown): value is string {
  return typeof value === "string" && /^(?:WUMP-?)?(?:[a-z]{4}-?[a-z0-9]{4}-?[a-z]{4}|[a-z0-9]{4}(?:-?[a-z0-9]{4}){3}(?:-?[a-z0-9]{4}-?[a-z0-9]{4})?|[a-z0-9]{5}(?:-?[a-z0-9]{5}){2})$/i.test(value);
}

export function availableCopies(group: GiftGroup, now: number) {
  let count = 0;
  for (const { start, end } of group.copies) {
    if ((start == null || start <= now) && (end == null || end > now)) count++;
  }
  return count;
}

export function visibleLinks(group: GiftGroup, links: GiftLink[], now: number) {
  if (!availableCopies(group, now)) return [];
  return links.filter((link) => (link.expiresAt == null || link.expiresAt > now) && link.pendingId === group.pendingId &&
    (group.pendingId != null || link.style === group.style));
}

function codeSource(session: PrivatePanelSession, skuId: string, planId: string | null, pending: Map<string, string>): GiftCodeSource {
  const state = createStore<LinkState>(() => ({ status: "unloaded", links: [] }));
  let sequence = 0;

  function read(code: Code): GiftLink | undefined {
    if (!code?.user || !snowflake(code.user.id) || !snowflake(code.sku_id)) invalid();
    if (code.user.id !== session.account || code.sku_id !== skuId || code.revoked || code.redeemed) return;
    const plan = code.subscription_plan?.id ?? code.subscription_plan_id ?? null;
    if (plan !== planId) return;
    if (!Number.isSafeInteger(code.uses) || code.uses < 0 || !Number.isSafeInteger(code.max_uses) || code.max_uses < 1) invalid();
    const expiresAt = code.expires_at == null ? null : timestamp(code.expires_at);
    if (code.uses >= code.max_uses || (expiresAt != null && expiresAt <= Date.now())) return;
    if (!validCode(code.code) || (code.gift_style != null && !Number.isSafeInteger(code.gift_style))) invalid();
    const pendingId = pending.get(code.code);
    return {
      key: sequence++, url: `https://discord.gift/${code.code}`, expiresAt, maxUses: code.max_uses,
      style: code.gift_style ?? null, pendingId, revocable: pendingId == null && code.gift_subscription_agreement == null,
    };
  }

  async function load() {
    const { status } = state.getState();
    if (status !== "unloaded" && status !== "failed") return;
    state.setState({ status: "loading" });
    try {
      session.assertCurrent();
      const query: Record<string, string[]> = { sku_id: [skuId] };
      if (planId != null) query.subscription_plan_id = [planId];
      const codes = await session.request<Code[]>("GET", codesPath, undefined, query);
      session.assertCurrent();
      if (!Array.isArray(codes)) invalid();
      const links = new Map<string, GiftLink>();
      for (const code of codes) {
        const link = read(code);
        if (link) links.set(link.url, link);
      }
      state.setState({ status: "ready", links: Array.from(links.values()) });
    } catch {
      state.setState({ status: "failed", links: [] });
    }
  }

  async function change(group: GiftGroup, revoke?: GiftLink) {
    const { status, links } = state.getState();
    if (status !== "ready" || group.pendingId != null || group.source?.state !== state) return;
    const now = Date.now();
    const visible = visibleLinks(group, links, now);
    if (revoke ? !revoke.revocable || !visible.includes(revoke) : visible.length >= availableCopies(group, now)) return;
    state.setState({ status: revoke ? "revoking" : "creating" });
    try {
      session.assertCurrent();
      if (revoke) {
        const code = revoke.url.slice("https://discord.gift/".length);
        if (!validCode(code)) invalid();
        await session.request("DELETE", `${codesPath}/${code}`);
        session.assertCurrent();
        revokeChatGift(code);
        state.setState(({ links }) => ({ status: "ready", links: links.filter((item) => item !== revoke) }));
      } else {
        const code = await session.request<Code>("POST", codesPath, {
          sku_id: skuId, subscription_plan_id: planId, gift_style: group.style,
        });
        session.assertCurrent();
        const link = read(code);
        if (!link || link.style !== group.style || link.pendingId != null || links.some((item) => item.url === link.url)) invalid();
        state.setState(({ links }) => ({ status: "ready", links: [...links, link] }));
      }
    } catch {
      state.setState({ status: "failed", links: [] });
    }
  }

  function claimed(code: string, uses: number) {
    const { links } = state.getState();
    const link = links.find((item) => item.url === `https://discord.gift/${code}`);
    if (link && uses >= link.maxUses) state.setState({ links: links.filter((item) => item !== link) });
  }

  return { state, load, change, claimed };
}

function product(sku: SKU): GiftGroup["product"] {
  const app = sku.application?.id === sku.application_id ? sku.application : undefined;
  const social = sku.tenant_metadata?.social_layer;
  return {
    applicationId: sku.application_id, applicationName: app?.name, icon: app?.icon, splash: app?.splash,
    social: sku.product_line === 14, image: social?.card_image_asset_id ?? sku.thumbnail_asset_id,
    background: social?.card_background_image_asset_id,
  };
}

function giftTitle(gift: Entitlement, sku?: SKU) {
  if (gift.gift_code_batch_id === blackFriday) return t("odsU6W");
  const plan = gift.subscription_plan;
  const name = typeof sku?.name === "string" ? sku.name : sku?.name?.default;
  const skuName = typeof name === "string" && name.trim() ? name : typeof plan?.name === "string" && plan.name.trim() ? plan.name :
    gift.sku_id === "521847234246082599" ? t("lG6a5x") : gift.sku_id === "978380684370378762" ? t("UbWtn5") : t("Rx4DRy");
  if (!plan || !Number.isSafeInteger(plan.interval_count) || plan.interval_count < 1) return skuName;
  const monthly = plan.interval === 1;
  const key = gift.gift_code_batch_id === stickers ? monthly ? "uZjpiJ" : "bJW1EA" : monthly ? "rCJvqo" : "Vd3Iu8";
  return t(key, { skuName, intervalCount: plan.interval_count });
}

function subscriptionTitle(subscription: Subscription) {
  const plan = subscription.items?.[0]?.plan_id;
  const skuName = t("lG6a5x");
  if (plan !== nitroGiftMonth && plan !== nitroGiftYear) return skuName;
  return t(plan === nitroGiftMonth ? "rCJvqo" : "Vd3Iu8", { skuName, intervalCount: 1 });
}

function giftedSubscriptions(plans: Subscription[]) {
  const subscriptions: GiftSubscription[] = [];
  const pendingCodes = new Map<string, string>();
  const pendingEntitlements = new Map<string, GiftSubscription>();
  for (const plan of plans) {
    if (!snowflake(plan?.id)) invalid();
    const gift = plan.gift_subscription;
    if (plan.type !== 5 || plan.status === 4 || gift == null) continue;
    if (!Number.isInteger(plan.status) || ![1, 2, 3].includes(gift.status)) invalid();
    const title = subscriptionTitle(plan);
    if (gift.status === 1) {
      const item: GiftSubscription = { id: plan.id, title, kind: "pending", expiresAt: timestamp(gift.acceptance_expires_at) };
      subscriptions.push(item);
      if (gift.initial_gift_code != null) {
        if (!validCode(gift.initial_gift_code)) invalid();
        pendingCodes.set(gift.initial_gift_code, plan.id);
      }
      if (gift.initial_entitlement_id != null) pendingEntitlements.set(gift.initial_entitlement_id, item);
    } else {
      const kind = plan.status === 2 || plan.status === 7 ? "payment_failed" :
        plan.canceled_at != null || gift.status === 3 ? "canceled" : "active";
      subscriptions.push({ id: plan.id, title, kind,
        recipientId: snowflake(gift.recipient_user_id) ? gift.recipient_user_id : undefined,
        renewsAt: kind === "active" ? timestamp(plan.current_period_end) : null,
      });
    }
  }
  subscriptions.sort((a, b) => Number(b.kind === "pending") - Number(a.kind === "pending") || compareIds(b.id, a.id));
  return { subscriptions, pendingCodes, pendingEntitlements };
}

export async function fetchPurchasedGifts(session: PrivatePanelSession): Promise<PurchasedGiftInventory> {
  session.assertCurrent();
  const synced = lastSync.get(session);
  const fullSync = synced == null || Date.now() - synced >= 3_600_000;
  const [gifts, plans] = await Promise.all([
    session.request<Entitlement[]>("GET", "/users/@me/entitlements/gifts"),
    session.request<Subscription[]>("GET", "/users/@me/billing/subscriptions", undefined, {
      sync_level: [fullSync ? "2" : "1"], with_gift_subscription: ["true"],
    }),
  ]);
  session.assertCurrent();
  if (!Array.isArray(gifts) || !Array.isArray(plans)) invalid();
  const { subscriptions, pendingCodes, pendingEntitlements } = giftedSubscriptions(plans);
  if (fullSync) lastSync.set(session, Date.now());

  const skus = new Map<string, SKU>();
  for (const gift of gifts) {
    if (!snowflake(gift?.id) || !snowflake(gift.sku_id)) invalid();
    if (gift.sku?.id === gift.sku_id && (gift.user_id == null || gift.user_id === session.account)) skus.set(gift.sku_id, gift.sku);
  }
  const sources = new Map<string, GiftCodeSource>();
  const groups = new Map<string, GiftGroup>();
  const batches = new Map<string, GiftGroup>();
  const now = Date.now();
  const seen = new Set<string>();
  for (const gift of gifts) {
    if (gift.deleted || gift.consumed || (gift.user_id != null && gift.user_id !== session.account) || seen.has(gift.id)) continue;
    seen.add(gift.id);
    const start = gift.starts_at == null ? null : timestamp(gift.starts_at);
    const end = gift.ends_at == null ? null : timestamp(gift.ends_at);
    if (end != null && end <= now) continue;
    const pending = pendingEntitlements.get(gift.id);
    const skuId = gift.sku_id;
    const planId = gift.subscription_plan?.id ?? null;
    const batch = gift.gift_code_batch_id;
    const style = batch == null ? gift.gift_style ?? null : null;
    if (style != null && (!Number.isSafeInteger(style) || style < 1)) invalid();
    const key = `${skuId}:${planId ?? ""}`;
    const groupKey = batch === stickers ? planId === nitroYear ? "year" : "other" : batch ?? `${key}:${style ?? ""}`;
    if (batch != null && batch !== stickers && batch !== blackFriday) continue;
    const collection = batch == null ? groups : batches;
    const copy = { start: start != null && start > now ? start : null, end };
    const existing = collection.get(groupKey);
    if (!pending && existing) {
      if (batch !== blackFriday) existing.copies.push(copy);
      continue;
    }
    const sku = skus.get(skuId);
    const group: GiftGroup = { title: giftTitle(gift, sku), skuId, planId, style, copies: [copy] };
    if (sku && (!gift.subscription_plan || (snowflake(planId) &&
      (gift.subscription_plan.sku_id == null || gift.subscription_plan.sku_id === skuId)))) {
      group.product = product(sku);
      let source = sources.get(key);
      if (!source) {
        source = codeSource(session, skuId, planId, pendingCodes);
        sources.set(key, source);
      }
      group.source = source;
    }
    if (pending?.kind === "pending") {
      copy.end = Math.min(end ?? Infinity, pending.expiresAt);
      group.pendingId = pending.id;
      pending.group = group;
    } else collection.set(groupKey, group);
  }
  return {
    groups: Array.from(groups.values()), subscriptions,
    batches: [blackFriday, "year", "other"].flatMap((key) => batches.get(key) ?? []),
    claimed(code: string, uses: number) {
      if (!validCode(code) || !Number.isSafeInteger(uses)) return;
      for (const source of sources.values()) source.claimed(code, uses);
    },
  };
}
