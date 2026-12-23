import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { Button, Heading, Spinner, Text } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import type { User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronLargeDownIcon, ChevronLargeUpIcon, GiftIcon, UnknownGameIcon } from "@/icons";
import { giftIcon } from "@/views/billing/gifting/giftImages";
import { getUser, onDispatch, useRelationship, useUser } from "@/stores";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import {
  availableCopies, fetchPurchasedGifts, visibleLinks,
  type GiftGroup, type GiftLink, type GiftSubscription, type PurchasedGiftInventory,
} from "@/stores/actions/purchasedGifts";
import { applicationIconURL, storeAssetURL } from "@/utils/cdn";
import { formatDate } from "@/utils/dates";
import { displayName } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import { gameAssetURL } from "@/views/gameProfile/media";
import { useSettingsNavigation } from "./navigation";
import { useStreamerMode } from "./streamerMode";
import { Category } from "./ui";
import "./purchasedGifts.css";

const hour = 3_600_000;
type Recipient = Pick<User, "username" | "global_name">;
interface InventoryContext {
  session: PrivatePanelSession;
  inventory?: PurchasedGiftInventory;
  failed: boolean;
  retry(): void;
  now: number;
}
const Inventory = createContext<InventoryContext | null>(null);

function nextHour(expires: number, now: number) {
  return expires > now ? Math.min(expires, now + (expires - now) % hour + 1) : Infinity;
}

function nextUpdate(inventory: PurchasedGiftInventory | undefined, now: number) {
  let next = Infinity;
  if (!inventory) return next;
  function include(group: GiftGroup) {
    for (const { start, end } of group.copies) {
      if (start != null && start > now) next = Math.min(next, start);
      if (end != null && end > now) next = Math.min(next, end);
    }
  }
  inventory.groups.forEach(include);
  inventory.batches.forEach(include);
  for (const sub of inventory.subscriptions) {
    if (sub.kind !== "pending") continue;
    next = Math.min(next, nextHour(sub.expiresAt, now));
    if (sub.group) include(sub.group);
  }
  return next;
}

export function PurchasedGiftsProvider({ session, children }: { session: PrivatePanelSession; children: ReactNode }) {
  const [inventory, setInventory] = useState<PurchasedGiftInventory>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (failed) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    fetchPurchasedGifts(session).then((value) => {
      if (!active) return;
      setInventory(value);
      unsubscribe = onDispatch(({ t, d }) => {
        if (t !== "GIFT_CODE_UPDATE") return;
        const update = d as { code: string; uses: number };
        if (update) value.claimed(update.code, update.uses);
      });
    }, () => { if (active) setFailed(true); });
    return () => { active = false; unsubscribe?.(); };
  }, [session, failed]);
  const now = Date.now();
  useDeadline(nextUpdate(inventory, now));
  return <Inventory value={{ session, inventory, failed, retry: () => setFailed(false), now }}>{children}</Inventory>;
}

function Loading() {
  return <div className="purchasedGiftLoading" role="status"><Spinner aria-label={t("pfChQr")} /></div>;
}

function Retry({ retry }: { retry(): void }) {
  return <div className="purchasedGiftRetry" role="alert">
    <Text variant="body-sm/normal">{t("+gWbn7")}</Text>
    <Button size="small" variant="secondary" onClick={retry}>{t("w3ND8L")}</Button>
  </div>;
}

function expiration(expiresAt: number, now: number) {
  return t("ltVZcJ", { hours: Math.max(0, Math.floor((expiresAt - now) / hour)) });
}

interface LinkProps {
  group: GiftGroup;
  session: PrivatePanelSession;
  source: NonNullable<GiftGroup["source"]>;
}

function LinkRow({ group, session, source, link, busy }: LinkProps & { link: GiftLink; busy: boolean }) {
  const masked = useStreamerMode((s) => s.enabled);
  const [mode, setMode] = useState<"default" | "success" | "error">("default");
  useEffect(() => {
    if (mode === "default") return;
    const timer = window.setTimeout(() => setMode("default"), 1000);
    return () => clearTimeout(timer);
  }, [mode]);
  async function copy() {
    try {
      session.assertCurrent();
      const { links, status } = source.state.getState();
      if (status !== "ready" || !visibleLinks(group, links, Date.now()).includes(link)) return;
      await navigator.clipboard.writeText(link.url);
      session.assertCurrent();
      setMode("success");
    } catch { setMode("error"); }
  }
  return <div className="purchasedGiftRow">
    <div className="purchasedGiftCode" data-mode={mode}>
      <input type="text" spellCheck={false} autoComplete="off" aria-label={t("/dG4NA")} readOnly value={masked ? t("0RLn47") : link.url}
        onClick={(event) => event.currentTarget.select()} />
      {typeof navigator.clipboard?.writeText === "function" && <Button variant={mode === "default" ? "brand" : mode === "error" ? "danger" : "success"}
        size="small" disabled={busy} onClick={copy} aria-live="polite">
        {mode === "success" ? t("XVvPjU") : mode === "error" ? t("i4GM3L") : t("OpuAlK")}
      </Button>}
    </div>
    <div className="purchasedGiftDetail">
      {link.expiresAt != null && expiration(link.expiresAt, Date.now())}
      {link.expiresAt != null && link.revocable && " \u2014\u00a0"}
      {link.revocable && <button type="button" className="purchasedGiftLink wc-focus-ring" disabled={busy}
        onClick={() => void source.change(group, link)}>{t("v6Yazx")}</button>}
    </div>
  </div>;
}

function GiftLinks({ group, session, source }: LinkProps) {
  const { status, links } = useStore(source.state);
  const now = Date.now();
  const visible = visibleLinks(group, links, now);
  let next = Infinity;
  for (const link of visible) if (link.expiresAt != null) next = Math.min(next, nextHour(link.expiresAt, now));
  useDeadline(next);
  if (status === "unloaded" || status === "loading") return <Loading />;
  if (status === "failed") return <Retry retry={source.load} />;
  const busy = status !== "ready";
  return <>
    {!group.pendingId && visible.length < availableCopies(group, now) && <div className="purchasedGiftRow purchasedGiftGenerate">
      <Text>{t("lELyPj")}</Text>
      <Button size="small" submitting={status === "creating"} disabled={busy} onClick={() => void source.change(group)}>
        {t("Q3Qguo")}
      </Button>
    </div>}
    {visible.map((link) => <LinkRow key={link.key} link={link} busy={busy} session={session} source={source} group={group} />)}
  </>;
}

function ProductIcon({ group, small = false }: { group?: GiftGroup; small?: boolean }) {
  const product = group?.product;
  const size = small ? 20 : 40;
  const id = product?.applicationId;
  if (!small && product?.social) {
    const image = storeAssetURL(id, product.image, 512);
    const background = storeAssetURL(id, product.background, 1024);
    if (image) return <img className="purchasedGiftGame" alt="" width={size} height={size} src={image}
      style={background ? { backgroundImage: `url(${background})` } : undefined} />;
  }
  if (!small && group?.style != null) return <GiftIcon size="custom" width={size} height={size} className="purchasedGiftBox" />;
  const icon = giftIcon(group && !group.pendingId ? group.skuId : "521847234246082599");
  const src = icon ? icon : snowflake(id) && product?.icon && /^[a-f0-9]{32}$/.test(product.icon)
    ? applicationIconURL(id, product.icon, size) : undefined;
  return src ? <img className="purchasedGiftGame" alt="" width={size} height={size} src={src} /> :
    <UnknownGameIcon size="custom" width={size} height={size} />;
}

interface CardProps {
  session: PrivatePanelSession;
  group?: GiftGroup;
  title: string;
  subtitle: ReactNode;
  claimedBy?: ReactNode;
  now: number;
}

function GiftCard({ session, group, title, subtitle, claimedBy, now }: CardProps) {
  const [open, setOpen] = useState(false);
  const source = group && availableCopies(group, now) ? group.source : undefined;
  const app = group?.product;
  const splash = app && snowflake(app.applicationId) && app.splash && /^[a-f0-9]{32}$/.test(app.splash)
    ? gameAssetURL(app.applicationId, { type: "hash", value: app.splash }) : undefined;
  const Chevron = open ? ChevronLargeUpIcon : ChevronLargeDownIcon;
  const header = <>
    {splash && <img className="purchasedGiftSplash" src={splash} alt="" />}
    <ProductIcon group={group} />
    <span className="purchasedGiftHeaderText">
      <span>{title}</span>
      {claimedBy}
      <span className="purchasedGiftSubtitle">{subtitle}</span>
    </span>
    {source && <Chevron size="md" />}
  </>;
  return <div className="purchasedGiftCard">
    {source ? <button type="button" className="purchasedGiftHeader wc-focus-ring" aria-expanded={open} onClick={() => {
      if (!open) void source.load();
      setOpen(!open);
    }}>{header}</button> : <div className="purchasedGiftHeader">{header}</div>}
    {open && group && source && <div className="purchasedGiftBody"><GiftLinks group={group} session={session} source={source} /></div>}
  </div>;
}

function GiftCards({ groups, now, session }: { groups: GiftGroup[]; now: number; session: PrivatePanelSession }) {
  return groups.map((group, i) => {
    let copies = 0, start = Infinity;
    for (const copy of group.copies) {
      if (copy.end != null && copy.end <= now) continue;
      copies++;
      if (copy.start != null && copy.start > now) start = Math.min(start, copy.start);
    }
    if (!copies) return null;
    const app = group.product;
    const subtitle = !availableCopies(group, now) ? t("Aqe2ZC", { date: formatDate(start, "LL") }) :
      app?.social && app.applicationName ? <><ProductIcon group={group} small />{t("6plpZi", { applicationName: app.applicationName, copies })}</> :
      t("zMcvcA", { copies });
    return <GiftCard key={i} title={group.title} group={group} session={session} now={now} subtitle={subtitle} />;
  });
}

function ClaimedBy({ id, recipient }: { id: string; recipient?: Recipient }) {
  const user = useUser(id) ?? recipient;
  const relationship = useRelationship(id);
  if (!user) return null;
  return <Text tag="span" variant="body-xs/semibold" color="text-muted">
    {t("kVUGot", { username: displayName(user, null, relationship) })}
  </Text>;
}

function Subscriptions({ plans, session, now }: { plans: GiftSubscription[]; session: PrivatePanelSession; now: number }) {
  const [names, setNames] = useState(() => new Map<string, Recipient>());
  useEffect(() => {
    let active = true;
    const needed = new Set<string>();
    for (const plan of plans) {
      if (plan.kind !== "pending" && plan.recipientId && !getUser(plan.recipientId)) needed.add(plan.recipientId);
    }
    for (const id of needed) {
      void session.request<User>("GET", `/users/${id}`).then((recipient) => {
        if (!active || recipient?.id !== id || typeof recipient.username !== "string") return;
        session.assertCurrent();
        const { username, global_name } = recipient;
        setNames((prev) => new Map(prev).set(id, { username, global_name }));
      }).catch(() => { });
    }
    return () => { active = false; };
  }, [plans, session]);
  return <div className="purchasedGiftList">{plans.map((plan) => {
    if (plan.kind === "pending") return <GiftCard key={plan.id} session={session} now={now} title={plan.title}
      group={plan.group} subtitle={expiration(plan.expiresAt, now)} />;
    const subtitle = plan.kind === "active" ? t("MR4VnX", { renewalDate: plan.renewsAt }) :
      plan.kind === "canceled" ? t("bWW0Gp") : t("nZIlOV");
    return <GiftCard key={plan.id} session={session} now={now} title={plan.title} subtitle={subtitle}
      claimedBy={plan.recipientId && <ClaimedBy id={plan.recipientId} recipient={names.get(plan.recipientId)} />} />;
  })}</div>;
}

export function PromotionGiftBatches() {
  const value = useContext(Inventory);
  if (!value?.inventory) return null;
  return <GiftCards groups={value.inventory.batches} session={value.session} now={value.now} />;
}

function Empty() {
  const { navigate } = useSettingsNavigation();
  return <div className="purchasedGiftsEmpty">
    <h3>{t("B1qgZn")}</h3>
    <p>{tx("HezvJ8", { $link: (children, key) =>
      <button key={key} type="button" className="purchasedGiftLink wc-focus-ring" onClick={() => navigate("nitro")}>{children}</button> })}</p>
  </div>;
}

export function PurchasedGifts({ session }: { session: PrivatePanelSession }) {
  const value = useContext(Inventory);
  const { navigate } = useSettingsNavigation();
  if (!value || value.session !== session) return null;
  const { inventory, now, failed, retry } = value;
  const recurring = !!inventory?.subscriptions.length;
  const purchased = inventory?.groups.some((group) => group.copies.some(({ end }) => end == null || end > now));
  return <Category id="purchased-gifts" title={t("FWe6CP")} badge={recurring &&
    <Button className="manageGiftedSubscriptions" size="small" variant="secondary" onClick={() => navigate("subscriptions")}>
      {t("KILp6/")}
    </Button>}>
    {failed ? <Retry retry={retry} /> : !inventory ? <Loading /> : !purchased && !recurring ? <Empty /> :
      <div className="purchasedGiftSections">
        {recurring && <div className="purchasedGiftSection">
          <Heading level={3} variant="heading-sm/medium">{t("trSpHX")}</Heading>
          <Subscriptions session={session} plans={inventory.subscriptions} now={now} />
        </div>}
        {purchased && <div className="purchasedGiftSection">
          {recurring && <Heading level={3} variant="heading-sm/medium">{t("LO0a0F")}</Heading>}
          <div className="purchasedGiftList"><GiftCards session={session} groups={inventory.groups} now={now} /></div>
        </div>}
      </div>}
  </Category>;
}
