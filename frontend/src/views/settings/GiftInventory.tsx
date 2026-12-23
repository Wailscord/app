import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Anchor, Button, EmptyState, Heading, Modal, Spinner, Text } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { LinkExternalSmallIcon, NitroWheelIcon } from "@/icons";
import { navigate } from "@/router";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { giftBilling, type GiftBilling } from "@/stores/actions/giftRedemption";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { assetURL } from "@/utils";
import { GiftMarketingBanner, GiftingBadgeProgress } from "./GiftExtras";
import { GiftPromotions } from "./GiftPromotions";
import { RedeemGift } from "./RedeemGift";
import { PurchasedGiftsProvider, PromotionGiftBatches, PurchasedGifts } from "./PurchasedGifts";
import { getEffectiveTheme, subscribeAppearance } from "./prefs";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { closeSettings } from "./store";
import { Category, Panel } from "./ui";
import "./giftInventory.css";

const giftPlans = [["Ve9Ge6", "511651880837840896"], ["rk4Uu8", "978380692553465866"]] as const;

export function ChooseGift({ close }: { close(): void }) {
  return <Modal title={t("wg/30i")} onClose={close} className="inventorySelectGift">
    <div className="inventoryGiftPlans">{giftPlans.map(([name, plan]) => <Anchor key={plan}
      href={`https://discord.com/billing/premium/subscribe?plan_id=${plan}&gift=true`}>
      <NitroWheelIcon size="lg" />
      <Heading variant="heading-lg/semibold" color="currentColor">{t(name)}</Heading>
      <Text variant="body-sm/medium" color="currentColor">{t("q5jLJB")} <LinkExternalSmallIcon size="xs" /></Text>
    </Anchor>)}</div>
    <Button fullWidth variant="secondary" onClick={() => { closeSettings(); navigate("/shop"); }}>{t("fYfGgK")}</Button>
  </Modal>;
}

function BlockedPayments() {
  const theme = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark");
  return <Category id="blocked-payments" title={t("vwMEHS")}>
    <div className="inventoryBlocked">
      <div><Text>{t("fev8MQ")}</Text>
        <Text>{tx("IHxEJU", { helpdeskArticle: "https://support.discord.com/hc/articles/4708041338391" })}</Text>
      </div>
      <img src={assetURL(theme === "light" ? "74570649d239edc8.svg" : "72378d7e29e72358.svg")} alt="" />
    </div>
  </Category>;
}

function Inventory({ blocked }: { blocked: boolean }) {
  const active = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [session] = useState(() => privatePanelSession(() => active.current));
  const [selecting, setSelecting] = useState(false);
  const store = useCurrentUser()?.store_country;
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState<GiftBilling | "failed">();
  const [walletRevision, setWalletRevision] = useState(0);
  useEffect(() => {
    if (blocked) return;
    let canceled = false;
    giftBilling(session, store).then((value) => { if (!canceled) setSource(value); }, () => {
      if (!canceled && !walletRevision) setSource("failed");
    });
    return () => { canceled = true; };
  }, [session, store, attempt, blocked, walletRevision]);
  const paused = blocked || source && source !== "failed" && source.blocked;
  return <PurchasedGiftsProvider session={session}>
    <Panel>
      <GiftMarketingBanner session={session} />
      {!paused && (source === "failed" ? <Category title={t("il+VCo")}>
        <Text role="alert" color="text-feedback-critical">{t("Sd9D/R")}</Text>
        <Button onClick={() => { setSource(undefined); setAttempt((n) => n + 1); }}>{t("0vTx7j")}</Button>
      </Category> : source ? <RedeemGift session={session} billing={source} onCredit={() => setWalletRevision((n) => n + 1)} />
        : <Spinner aria-label={t("pfChQr")} />)}
      <GiftPromotions session={session}><PromotionGiftBatches /></GiftPromotions>
      <GiftingBadgeProgress session={session} onGift={() => setSelecting(true)} />
      <PurchasedGifts session={session} />
      {paused && <BlockedPayments />}
    </Panel>
    {selecting && <ChooseGift close={() => setSelecting(false)} />}
  </PurchasedGiftsProvider>;
}

export function GiftInventoryPage() {
  const hidden = useStreamerMode(hidePersonalInformation);
  const generation = useAccountSecurityGeneration();
  const connected = useLurkingStore((s) => s.connected);
  const auth = useUserStore((s) => s.authSession);
  const account = useCurrentUser();
  const blocked = useExperimentBucket("2026-03-block-purchases") === 1;
  if (hidden) return <Panel><EmptyState title={t("Br1ls3")}>{t("4nXLnE")}</EmptyState></Panel>;
  if (!connected || !account || !auth) return <Panel><Spinner aria-label={t("pfChQr")} /></Panel>;
  const store = account.store_country;
  return <Inventory key={`${account.id}:${generation}:${getLocale()}:${blocked}:${store?.country}:${store?.set_at}`} blocked={blocked} />;
}
