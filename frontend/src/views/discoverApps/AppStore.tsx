import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Button, Modal, Spinner, Text } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t, tx, useLocale } from "@/i18n";
import { ServerIcon, UserIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { openApps } from "@/router";
import type { DirectoryApplication } from "@/stores/appDirectory";
import { isApplicationRestricted, useApplications } from "@/stores/applications";
import { canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { onDispatch } from "@/stores/dispatcher";
import { getGuild, isJoinedGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { applicationIconURL, isAnimatedHash, userBannerURL } from "@/utils/cdn";
import { billingSessionId } from "@/views/billing/data";
import { AppIcon, DirectoryError } from "./AppCard";
import { CopyStoreLink, ProductCard, ProductDetails, productLabel, useCurrentProduct } from "./Products";
import { rememberStoreBadges } from "./storePreviews";
import { appPurchase, storeTestGeneration, type AppPurchase } from "./listings";
import { directoryProducts, nextGrantChange, productStateAt, sameStoreProduct, serverTierWindows, type DirectoryProduct } from "./storeData";
import { appSelection, type AppSelection } from "./subscription";
import { usePublicApp } from "./usePublicApp";
import "./store.css";

const AppSubscribe = lazy(() => import("./AppSubscribe"));
const Checkout = lazy(async () => {
  const [checkout] = await Promise.all([import("@/views/gameProfile/commerce/Checkout"), import("@/views/gameProfile/commerce/commerce.css")]);
  return { default: checkout.GameCommerceCheckout };
});

export interface StoreTarget {
  guildId?: string;
  selection?: { product: DirectoryProduct; purchase: boolean; authorization: number };
}

function StoreTerms({ app, inline }: { app: DirectoryApplication; inline?: boolean }) {
  const terms = app.terms_of_service_url, privacy = app.privacy_policy_url;
  if (inline) return terms || privacy ? <Text className="apps-storeTerms" variant="body-sm/normal">
    {tx(terms && privacy ? "nylPOT" : terms ? "0cPyDz" : "loYGC/", {
      termsHook: (children, key) => <a key={key} {...contentLink(terms)}>{children}</a>,
      privacyHook: (children, key) => <a key={key} {...contentLink(privacy)}>{children}</a>,
    })}
  </Text> : null;
  return <Text variant={terms || privacy ? "body-sm/normal" : "body-xs/normal"} color="text-strong">
    {terms && <a {...contentLink(terms)}>{t("8S0kcM")}</a>}
    {terms && privacy && " \u2022 "}
    {privacy && <a {...contentLink(privacy)}>{t("ZpyeCm")}</a>}
    {!terms && !privacy && t("3ZY+0D")}
  </Text>;
}

function StoreHeading({ app }: { app: DirectoryApplication }) {
  const reduced = useReducedMotion();
  const [hover, setHover] = useState(false);
  const { bot } = app;
  const banner = bot && userBannerURL(bot.id, bot.banner, false, 1024);
  const background = banner ?? (app.icon && applicationIconURL(app.id, app.icon, 100));
  const moving = bot && hover && !reduced && isAnimatedHash(bot.banner) && userBannerURL(bot.id, bot.banner, true, 1024);
  return <div className="apps-storeHeading" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
    {background && <div className="apps-storeBackground" style={{ backgroundImage: `url("${background}")` }} />}
    <div><AppIcon app={app} size={64} /><Text variant="heading-xl/semibold">{app.name}</Text></div>
    {banner && <div className="apps-storeBanner" style={{ backgroundImage: `url("${moving || banner}")` }} />}
  </div>;
}

export function AppStore({ app, skuId, preview }: { app: DirectoryApplication; skuId?: string; preview?: boolean }) {
  return <Products app={app} skuId={skuId} inline preview={preview}
    details={(id) => openApps({ type: "application", applicationId: app.id, section: "store", skuId: id, preview }, { replace: true })} />;
}

export function StoreModal({ app: source, owner, generation, close, target }: {
  app: DirectoryApplication; owner: object; generation: number; close(): void; target?: StoreTarget;
}) {
  const connected = useLurkingStore((s) => s.connected && s.generation === generation);
  const current = useUserStore((s) => s.authSession === owner) && connected;
  const user = useCurrentUser();
  const restricted = useApplications(() => isApplicationRestricted(source, user?.nsfw_allowed));
  const app = usePublicApp(current && !restricted ? source : undefined);
  const [skuId, setSkuId] = useState<string>();
  const [selection, select] = useState(target?.selection);
  const requested = useRef(selection?.purchase ? selection : undefined);
  useEffect(() => { if (!current) close(); }, [current, close]);
  if (!current || !user) return null;
  if (restricted) return <Modal title={t("bZBN64")} onClose={close}><Text>{t("LPOzxB")}</Text></Modal>;
  if (!app?.storefront_available) {
    return <Modal title={t("bZBN64")} onClose={close}>{app === undefined ? <Spinner /> : <DirectoryError />}</Modal>;
  }
  const title = t("XDRjs5", { appName: source.name });
  if (selection) return <Products app={app} skuId={selection.product.sku.id} details={close} request={requested}
    preferredGuildId={target?.guildId} openStore={() => select(undefined)} />;
  return <Modal aria-label={title} title={<span className="apps-storeTitle">{title}<CopyStoreLink appId={app.id} /></span>}
    size="xxl" onClose={close} footer={<StoreTerms app={app} />}>
    <Products app={app} skuId={skuId} details={setSkuId} preferredGuildId={target?.guildId} />
  </Modal>;
}

type Catalog = Awaited<ReturnType<typeof directoryProducts>>;
interface StoreProps {
  app: DirectoryApplication; skuId?: string; details(id?: string): void; inline?: boolean; preview?: boolean;
  request?: { current: StoreTarget["selection"] }; preferredGuildId?: string; openStore?: () => void;
}

function Products(props: StoreProps) {
  const user = useCurrentUser();
  const owner = useUserStore((s) => s.authSession);
  const locale = useLocale();
  const mode = useApplicationTestMode(() => storeTestGeneration(props.app.id));
  if (!user || !owner) return <Spinner />;
  const { app } = props;
  if (!app.storefront_available || isApplicationRestricted(app, user.nsfw_allowed)) return <DirectoryError />;
  return <CatalogView key={`${app.id}:${billingSessionId()}:${locale}:${user.nsfw_allowed}:${!!props.preview}:${mode}`} {...props} account={user.id} owner={owner} />;
}

function orderFor(row: DirectoryProduct, account: string) {
  if (productStateAt(row) !== "available") return;
  if (!row.scope) return appPurchase(row.listingId, row.sku);
  if (!isApplicationInTestMode(row.sku.application_id)) return appSelection(row, account);
}

function findProduct(result: Catalog, skuId: string) {
  return result.items.find((row) => row.sku.id === skuId) ?? result.plans.find((row) => row.sku.id === skuId);
}

interface CatalogProps extends StoreProps { account: string; owner: object }

function useCatalog({ app, account, owner, preview, request }: CatalogProps) {
  const [result, setResult] = useState<Catalog | null>();
  const [order, setOrder] = useState<AppPurchase | AppSelection>();
  const directCheckout = useRef(false);
  useEffect(() => onDispatch(({ t }) => {
    if (t === "AUTH_SESSION_CHANGE" || t === "CONNECTION_CLOSED") setOrder(undefined);
  }), []);
  useEffect(() => {
    if (order) return;
    let generation = 0;
    function reload() {
      const current = ++generation;
      setResult(undefined);
      void directoryProducts(app.id, account).then((value) => {
        if (generation !== current || owner !== useUserStore.getState().authSession || value.testGeneration !== storeTestGeneration(app.id)) return;
        setResult(value);
        rememberStoreBadges(app.id, value);
        if (request?.current && !preview) {
          const { product, authorization } = request.current;
          request.current = undefined;
          const row = findProduct(value, product.sku.id);
          if (row && authorization === useApplicationTestMode.getState().authorizationGeneration && sameStoreProduct(row, product)) {
            const checkout = orderFor(row, account);
            directCheckout.current = !!checkout;
            setOrder(checkout);
          }
        }
      }, () => { if (generation === current) setResult(null); });
    }
    reload();
    const unsubscribe = onDispatch(({ t, d }) => {
      if (owner !== useUserStore.getState().authSession) return;
      if (t.startsWith("ENTITLEMENT_") && (d as { application_id?: string })?.application_id === app.id ||
          t.startsWith("USER_SUBSCRIPTION_") && (d as { type?: number })?.type === 3) reload();
    });
    return () => { generation++; unsubscribe(); };
  }, [app.id, account, owner, order, preview, request]);
  return { order, setOrder, result, directCheckout, sandbox: !!result?.testGeneration };
}

function useSubscribedServer({ app, account, preferredGuildId }: CatalogProps, plans?: DirectoryProduct[]) {
  const guild = useAccess(() => preferredGuildId && isJoinedGuild(preferredGuildId) && canViewGuildContent(preferredGuildId)
    ? getGuild(preferredGuildId) : undefined);
  const guildId = guild?.id;
  const [status, setStatus] = useState<{ guildId: string; plans: DirectoryProduct[]; windows: Awaited<ReturnType<typeof serverTierWindows>> }>();
  useEffect(() => {
    setStatus(undefined);
    if (!guildId || !plans?.some((row) => row.scope === "guild")) return;
    let live = true;
    void serverTierWindows(app.id, account, guildId, plans).then((windows) => {
      if (live) setStatus({ guildId, plans, windows });
    }, () => { });
    return () => { live = false; };
  }, [guildId, plans, app.id, account]);
  const windows = status && status.guildId === guildId && status.plans === plans ? status.windows : undefined;
  const now = Date.now();
  useDeadline(nextGrantChange(windows, now));
  return (id: string) => windows?.some((w) => w.skuId === id && w.start <= now && now < w.end) ? guild : undefined;
}

function CatalogView(props: CatalogProps) {
  const { app, skuId, account, owner, details, inline, preview, preferredGuildId, openStore } = props;
  const { order, setOrder, result, directCheckout, sandbox } = useCatalog(props);
  const subscribedServer = useSubscribedServer(props, openStore || preview || sandbox || order ? undefined : result?.plans);
  const completed = useRef(false);
  const selected = useCurrentProduct(skuId && result ? findProduct(result, skuId) : undefined);
  function purchase(row: DirectoryProduct) {
    if (preview || row.state !== "available" || result?.testGeneration !== storeTestGeneration(app.id) || owner !== useUserStore.getState().authSession) return;
    setOrder(orderFor(row, account));
  }
  const close = () => details();
  if (!result) {
    const status = result === undefined ? <Spinner /> : <DirectoryError />;
    return openStore ? <Modal title={app.name} onClose={close}>{status}</Modal> : status;
  }
  function finish(complete = false) {
    if (directCheckout.current) {
      close();
      if (complete && owner === useUserStore.getState().authSession) {
        void directoryProducts(app.id, account).then((value) => {
          if (owner === useUserStore.getState().authSession) rememberStoreBadges(app.id, value);
        }, () => { });
      }
      return;
    }
    setOrder(undefined);
    if (complete && skuId && order && "tier" in order) close();
  }
  function section(rows: DirectoryProduct[], title: string, Icon?: typeof ServerIcon) {
    return rows.length > 0 && <section>
      <Text className="apps-storeSectionTitle" variant="heading-lg/semibold" color="text-strong">{Icon && <Icon size="md" />}{title}</Text>
      <div className="apps-products">{rows.map((row) => <ProductCard key={row.sku.id} row={row} details={details}
        subscribedServer={row.scope === "guild" ? subscribedServer(row.sku.id) : undefined}
        purchase={preview || sandbox && row.scope ? undefined : purchase} />)}</div>
    </section>;
  }
  const heading = <><AppIcon app={app} size={24} />{app.name}</>;
  const dialog = order ? <Suspense fallback={<Spinner />}>
      {"tier" in order ? <AppSubscribe order={order} preferredGuildId={preferredGuildId} close={finish} /> :
        <Checkout applicationId={app.id} skuId={order.sku.id} gift={false} catalog={order}
          onCompleted={() => { completed.current = true; }} onClose={() => finish(completed.current)} />}
    </Suspense> : skuId && (selected ? <Modal onClose={close} size="large" className="apps-productModal" aria-label={app.name}
      title={openStore ? <button className="apps-storeTitle wc-focus-ring" onClick={openStore}>{heading}</button> : <span className="apps-storeTitle">{heading}</span>}
      footer={<><StoreTerms app={app} /><div className="apps-productButtons">
        <CopyStoreLink appId={app.id} skuId={skuId} />
        {preview || sandbox && selected.scope ? <Text variant="body-md/semibold">{productLabel(selected, true)}</Text> :
          <Button disabled={selected.state !== "available"} onClick={() => purchase(selected)}>{productLabel(selected)}</Button>}
      </div></>}>
      <ProductDetails row={selected} />
    </Modal> : <Modal onClose={close} title={t("0Bf80I")} size="small" footer={<Button onClick={close}>{t("BddRzS")}</Button>}>
      <Text variant="body-md/normal">{t("omH3bq")}</Text>
    </Modal>);
  if (openStore) return dialog;
  return <div className={inline ? "apps-store" : "apps-store apps-storeStandalone"}>
    {!inline && <StoreHeading app={app} />}
    {section(result.plans.filter((row) => row.scope === "user"), t("dxfZph"), UserIcon)}
    {section(result.plans.filter((row) => row.scope === "guild"), t("XIhSoj"), ServerIcon)}
    {section(result.items, t("yUGTs8"))}
    {inline && <StoreTerms app={app} inline />}
    {dialog}
  </div>;
}
