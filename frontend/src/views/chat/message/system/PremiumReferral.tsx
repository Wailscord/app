import { lazy, Suspense, useEffect, useState } from "react";
import { Button, Modal, Spinner } from "@/components/common";
import type { Channel, Message } from "@/discord/types";
import { getLocale, t, tx } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useTrial, watchTrial, type ResolvedTrial } from "@/stores/actions/referrals";
import { useCurrentUser, useUser } from "@/stores/user";
import { assetURL } from "@/utils";
import type { TrialCheckout } from "@/views/billing/trial";
import { trialLinks as help, TrialPicker } from "@/views/billing/TrialPicker";
import { MessageType } from "../../constants";
import { privateOffer, usePrivateOffer, type PrivateOffer } from "./privateOffer";
import { SystemRow } from "./SystemRow";
import "./squad.css";

const art = "https://cdn.discordapp.com/assets/content/60fb932c6ca2a353188680784e8689fa8384d04e7b7abbb8660c25dbb70afb9c.svg";
const Checkout = lazy(() => import("@/views/billing/SubscriptionCheckout").then(({ SubscriptionCheckout }) => ({ default: SubscriptionCheckout })));
const resolve = (message: Message, channel: Channel) => privateOffer(message, channel, MessageType.PREMIUM_REFERRAL);

function formatDate(ms: number) { return new Intl.DateTimeFormat(getLocale(), { dateStyle: "long" }).format(ms); }
export function trialExpiration(offer: ResolvedTrial, now: number) {
  if (offer.redeemed) return offer.ends ? t("nP0ivR", { date: formatDate(offer.ends) }) : t("Osji1u");
  if (offer.expires === null) return null;
  const minutes = (offer.expires - now) / 60_000;
  if (minutes <= 0) return t("PuSHfU", { date: formatDate(offer.expires) });
  if (minutes > 1440) return t("g9s+dA", { numDays: Math.floor(minutes / 1440) });
  if (minutes >= 60) return t("k9v33y", { numHours: Math.floor(minutes / 60) });
  return t("/d0GmT", { numMinutes: Math.floor(minutes) });
}

async function loadReview(source: PrivateOffer, session: PrivatePanelSession): Promise<TrialCheckout> {
  const [{ pendingSubscription }, { prepareTrial }] = await Promise.all([import("@/views/billing/subscriptionSettlement"), import("@/views/billing/trial")]);
  session.assertCurrent();
  const pending = pendingSubscription({ account: session.account, offer: source })?.checkout;
  if (pending) {
    if (!("offer" in pending) || pending.offer.id !== source.id || pending.login.aborted) throw new Error(t("TfxqUO"));
    return pending;
  }
  return prepareTrial(session, source);
}

function ReviewTrial({ source, close }: { source: PrivateOffer; close(): void }) {
  const [review, setReview] = useState<TrialCheckout | null>();
  useEffect(() => {
    let mounted = true;
    const session = privatePanelSession(() => mounted && source.current());
    void loadReview(source, session).then((value) => { if (mounted) setReview(value); }, () => { if (mounted) setReview(null); });
    return () => { mounted = false; };
  }, [source]);
  if (review === null) return <Modal title={t("UleS91")} onClose={close}><p role="alert">{t("rTU7/z")}</p></Modal>;
  const loading = <Modal aria-label={t("pfChQr")} onClose={close}><Spinner /></Modal>;
  return review ? <Suspense fallback={loading}><Checkout initial={review} onClose={close} /></Suspense> : loading;
}

function Offer({ source, message, compact }: { source: PrivateOffer; message: Message; compact: boolean }) {
  const me = useCurrentUser(), sender = useUser(source.sender), recipient = useUser(source.recipient);
  const state = useTrial(source), offer = state.value;
  const [open, setOpen] = useState<PrivateOffer>();
  const [now, setNow] = useState(Date.now);
  const expires = offer?.redeemed ? null : offer?.expires;
  useEffect(() => state.refreshing ? watchTrial(source) : undefined, [source, state]);
  useEffect(() => {
    if (expires == null || expires <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(60_000, expires - now));
    return () => clearTimeout(timer);
  }, [expires, now]);
  if (!me || !sender || !recipient) return null;
  const { sent } = source;
  const close = () => setOpen(undefined);
  const review = open === source && (sent ? <TrialPicker current={source.current} close={close} /> : <ReviewTrial source={source} close={close} />);
  const expired = expires != null && expires <= now;
  const hasNitro = !!recipient.premium_type && !offer?.redeemed;
  return <>
    {!offer ? state.refreshing ? <Spinner /> : <img className="invalidTrial" width={200} height={102} src={assetURL("eb4644cbe2f3e90f.svg")} alt={t("rTU7/z")} /> :
      <SystemRow message={message} compact={compact} timestamp={false} icon={<NitroWheelIcon size="md" />} accessory={
        <div className="squadInvite nitroTrial">
          <img src={proxied(art)} width={144} height={84} alt="" />
          <div>
            <h2>{sent ? hasNitro ? t("qABVhL", { recipient: recipient.username }) : t("LAGZfq") :
              offer.redeemed ? t("X+BmpU") : hasNitro ? t("Mptau/", { username: recipient.username }) : t(expired ? "nYvpUl" : "HtTvXA")}</h2>
            <p>{sent ? hasNitro ? tx("u7hyDx", help) : t("0gnFLC", { recipient: recipient.username }) :
              hasNitro ? tx("LwCwT9", help) : !offer.redeemed && t(expired ? "wJdBEZ" : "wOQByA", { sender: sender.username })}</p>
            <div className="squadInviteActions">
              <Button className={sent ? undefined : "squadCTA"} icon={sent ? undefined : NitroWheelIcon}
                disabled={state.refreshing || !sent && (offer.redeemed || expired || !!me.premium || !!me.premium_type || !me.verified)}
                onClick={() => setOpen(source)}>{t(sent ? "Lm2nFc" : "O0etsF")}</Button>
              {!sent && (!hasNitro || offer.redeemed) && <span>{!me.verified ? t("OUk6dH") : trialExpiration(offer, now)}</span>}
            </div>
          </div>
        </div>
      }>{sent ? t("4/EMxl", { receiver: recipient.username }) : tx("yisueA", { sender: sender.username, ...help })}</SystemRow>}
    {review}
  </>;
}
export function PremiumReferral({ message, channel, compact }: { message: Message; channel: Channel; compact: boolean }) {
  const source = usePrivateOffer(message, channel, resolve);
  return source ? <Offer source={source} message={message} compact={compact} /> : null;
}
