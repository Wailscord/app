import { Browser } from "@wailsio/runtime";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Spinner } from "@/components/common";
import { ChannelType, type Channel, type CurrentUser, type Message } from "@/discord/types";
import { t, tx } from "@/i18n";
import { GiftIcon, InventoryIcon } from "@/icons";
import { isMock } from "@/platform/native";
import { navigate } from "@/router";
import { giftClaimError, giftRejection, resolveChatGift, type GiftDetails, type GiftLookup } from "@/stores/actions/giftRedemption";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { COLLECTIBLES_APPLICATION_ID } from "@/stores/actions/shop";
import { chatGift, finishGiftClaim, retryChatGift, useChatGift, watchChatGift } from "@/stores/chatGifts";
import { useExperimentBucket } from "@/stores/experiments";
import { giftInLibrary, hiddenInLibrary, useLibraryStore } from "@/stores/library";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { userName } from "@/utils/names";
import { storeAssetURL } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";
import { GiftArt } from "@/views/billing/gifting/GiftOptions";
import { giftIcon } from "@/views/billing/gifting/giftImages";
import { giftRecipient, useGiftEnabled } from "@/views/billing/gifting/target";
import { openGift } from "@/views/composer/Creation";
import { openSettings } from "@/views/settings/store";
import { MediaWarning } from "./attachments";
import { usePrivateShareSource } from "./useShopSource";
import "./giftEmbeds.css";

const AcceptGift = lazy(async () => ({ default: (await import("@/views/settings/RedeemGift")).AcceptGift }));
interface Source { message: Message; channel: Channel }
interface CardProps extends Source { current(): boolean; me: CurrentUser; code: string; giftBack: boolean }
interface Review { session: PrivatePanelSession; result: Extract<GiftLookup, { kind: "gift" }> }

export function GiftEmbeds({ message, channel, codes, spoiler }: Source & { codes: string[]; spoiler: boolean }) {
  const current = usePrivateShareSource(message, channel);
  const me = useCurrentUser();
  const canSend = useGiftEnabled(channel);
  const treatment = useExperimentBucket("2026-10-dm-gift-back-button");
  const [revealed, setRevealed] = useState<Message>();
  if (!me || !current) return null;
  if (spoiler && revealed !== message) return <MediaWarning warning="spoiler" onReveal={() => setRevealed(message)} />;
  const giftBack = treatment === 1 && canSend && channel.type === ChannelType.DM && message.author.id !== me.id &&
    !message.webhook_id && giftRecipient(channel)?.id === message.author.id;
  return <div className="chatGifts">{codes.map((code) => <GiftPreview key={code} {...{ message, channel, current, code, me, giftBack }} />)}</div>;
}

function GiftPreview(props: CardProps) {
  const { current, me, message, code } = props;
  const gift = useChatGift(code);
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const agreement = message.type === 41 || message.author.id === me.id;
  useEffect(() => {
    if (!ref.current || seen) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setSeen(true); observer.disconnect(); }
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen]);
  useEffect(() => {
    if (seen) return watchChatGift(code, agreement, current);
  }, [code, current, agreement, seen, attempt]);
  const expires = typeof gift === "object" ? gift.expires : Infinity;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!Number.isFinite(expires)) return;
    const left = expires - Date.now();
    if (left <= 0) { if (now < expires) setNow(Date.now()); return; }
    const timeout = setTimeout(() => setNow(Date.now()), left % 3600_000 + 1);
    return () => clearTimeout(timeout);
  }, [expires, now]);
  if (!seen || !gift) return <div ref={ref} className="chatGiftCard chatGiftSkeleton" role="status" aria-label={t("ZTNur7")}><div /><div /></div>;
  if (gift === "failed" || gift === "limited") return <Tile title={t("Vo5yHw")} body={t(gift === "limited" ? "GX91jv" : "s9+XlB")}
    actions={<Button size="small" onClick={() => { if (current()) { retryChatGift(code); setAttempt((a) => a + 1); } }}>{t("w3ND8L")}</Button>} />;
  const self = (typeof gift === "object" ? gift.senderId : undefined) === me.id ||
    (typeof gift !== "object" || !gift.senderId) && message.author.id === me.id;
  if (typeof gift === "string" || expires <= now && !gift.redeemed && !gift.claimed) {
    return <Tile title={t(self ? "mT9B49" : "Vo5yHw")} body={t(gift === "unsupported" ? "QXgO5w" : self ? "eEM3dq" : "tB8S6u")}
      actions={self ? <Button size="small" onClick={() => current() && openSettings("gift-inventory")}>{t("jcSP+g")}</Button> : <>
        <Button size="small" variant={props.giftBack ? "secondary" : "brand"} disabled>{t("bUvv1f")}</Button><GiftBack {...props} primary /></>} />;
  }
  if (gift.promotion) return <Tile title={t("X4p5uH")} media={<GiftMedia gift={gift} />} body={t("VIuwD7")}
    actions={<Button size="small" disabled={isMock} onClick={() => {
      if (current() && !isMock && gift === chatGift(code) && gift.expires > Date.now()) void Browser.OpenURL(`https://discord.com/billing/promotions/${code}`);
    }}>{t("71nuwc")}</Button>} />;
  return <AvailableGift {...props} gift={gift} now={now} self={self} />;
}

function Tile({ title, media, body, actions, inspect }: {
  title: string; media?: ReactNode; body: ReactNode; actions: ReactNode; inspect?: () => void;
}) {
  return <div className="chatGiftCard">
    {media && <div className="chatGiftMedia">{media}</div>}
    <div className="chatGiftDescription">
      <h3>{inspect ? <button className="chatGiftInspect" onClick={inspect}>{title}</button> : title}</h3>
      <div className="chatGiftBody">{body}</div><div className="chatGiftActions">{actions}</div>
    </div>
  </div>;
}
function GiftMedia({ gift }: { gift: GiftDetails }) {
  if (gift.style && !gift.gameItem) return <div className={gift.style <= 3 ? "chatGiftWrap seasonal" : "chatGiftWrap"}>
    <GiftArt style={gift.style} selected size={234} />
  </div>;
  const image = storeAssetURL(gift.applicationId, gift.image, 600);
  const icon = !image && giftIcon(gift.skuId);
  return image ? <img className="chatGiftCover" src={image} alt="" /> : icon ? <img className="chatGiftIcon" src={icon} alt="" /> : <GiftIcon width={70} height={70} />;
}
function GiftBack({ giftBack, current, channel, primary }: CardProps & { primary: boolean }) {
  return giftBack ? <Button icon={GiftIcon} size="small" variant={primary ? "brand" : "secondary"}
    onClick={() => { if (current()) openGift(channel); }}>{t("8NN5eX")}</Button> : null;
}

function personalNote({ message, channel }: Source, gift: GiftDetails) {
  if (message.type !== 41 || message.embeds.length !== 1 || message.embeds[0].type !== "gift" || message.webhook_id ||
    !gift.senderId || message.author.id !== gift.senderId || giftRecipient(channel)?.id !== gift.senderId) return;
  const info = message.gift_info as { emoji?: { name?: unknown }; sound?: { id?: unknown } } | undefined;
  const name = info?.emoji?.name, id = info?.sound?.id;
  return { message: message.content.slice(0, 190), emojiName: typeof name === "string" && name.length <= 64 ? name : undefined,
    soundId: snowflake(id) ? id : undefined };
}

function description(gift: GiftDetails, self: boolean, me: CurrentUser, owned: boolean, note?: string) {
  const skuName = gift.name, username = gift.sender, maxUses = gift.maxUses;
  if (note != null && !self && !gift.redeemed) return gift.gameItem ? note : null;
  if (gift.redeemed && (gift.plan || gift.gameItem || gift.applicationId === COLLECTIBLES_APPLICATION_ID)) return t("mVC3Cv");
  if (gift.redeemed || owned) return tx(gift.redeemed ? "ss/L+/" : "UdXO8P", { skuName, onViewInLibrary: "",
    $link: (children, key) => <button key={key} className="chatGiftLink" onClick={() => navigate("/library")}>{children}</button> });
  if (gift.claimed) return t("ARWFQX");
  if (!me.verified) return tx("GQxl7v", { onClick: "", $link: (children, key) =>
    <button key={key} className="chatGiftLink" onClick={() => openSettings("account")}>{children}</button> });
  if (self) return gift.flags & 4 || gift.plan?.agreement != null ? t("A+etHx", { skuName }) : t("lQI+cB");
  if (gift.flags & 2 && (me.premium || (me.premium_type ?? 0) > 0)) return t("UCIU9y");
  if (gift.flags & 1) return t("iA5vA1");
  if (maxUses > 1) return username ? tx(gift.plan ? "l3VxgG" : "9cYrw5", { username, skuName, maxUses, totalCopies: maxUses })
    : t(gift.plan ? "svrO3W" : "3AgAn3", { skuName, maxUses, totalCopies: maxUses });
  if (gift.plan) return tx(username ? gift.plan.monthly ? "/RDIEA" : "3CX6Ev" : gift.plan.monthly ? "2O4lo5" : "+XjmsR",
    { username: username ?? "", skuName, intervalCount: gift.plan.count });
  return username ? tx("3HsdQ/", { username }) : t("Jdnjjj");
}

function sameGift(first: GiftDetails, fresh: GiftDetails) {
  return fresh.skuId === first.skuId && fresh.applicationId === first.applicationId && fresh.senderId === first.senderId &&
    fresh.style === first.style && fresh.flags === first.flags && fresh.plan?.monthly === first.plan?.monthly &&
    fresh.plan?.count === first.plan?.count && (first.plan?.agreement === undefined || fresh.plan?.agreement === first.plan.agreement);
}

function AvailableGift(props: CardProps & { gift: GiftDetails; now: number; self: boolean }) {
  const { code, me, current, channel, gift, self, now } = props;
  const note = personalNote(props, gift);
  const owned = useLibraryStore(() => giftInLibrary(gift, me));
  const hidden = useLibraryStore(() => hiddenInLibrary(gift));
  const disabled = owned || !!giftClaimError(gift, me);
  const [review, setReview] = useState<Review>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const active = useRef<PrivatePanelSession | undefined>(undefined);
  useLayoutEffect(() => {
    setReview(undefined); setBusy(false); setError(undefined);
    return () => { active.current = undefined; };
  }, [current]);
  const close = () => { active.current = undefined; setReview(undefined); };
  async function inspect() {
    if (active.current || disabled || !current() || chatGift(code) !== gift || giftInLibrary(gift, me) || giftClaimError(gift)) return;
    const session: PrivatePanelSession = privatePanelSession(() => active.current === session && current());
    active.current = session;
    setBusy(true); setError(undefined);
    try {
      const result = await resolveChatGift(session, code, channel.id);
      session.assertCurrent();
      if (result.kind !== "gift" || !sameGift(gift, result.gift)) throw new Error("Gift changed");
      const check = () => {
        session.assertCurrent();
        const latest = chatGift(code), account = getCurrentUser();
        if (typeof latest !== "object" || !account || !sameGift(latest, result.gift) || giftInLibrary(result.gift, account)) throw new Error("Gift changed");
        const denial = giftClaimError(latest) ?? giftClaimError(result.gift);
        if (denial) throw denial;
      };
      check();
      setReview({ session, result: { ...result, accept: async () => { check(); await result.accept(); } } });
    } catch (reason) {
      if (active.current !== session || !current()) return;
      if (reason != null) finishGiftClaim(code, reason);
      setError(giftRejection(reason));
      active.current = undefined;
    } finally { if (current() && (!active.current || active.current === session)) setBusy(false); }
  }
  const title = note ? t("t1SOId", { recipientDisplayName: userName(me) }) : t(gift.plan ? self ? "2PJ1NP" : "hrnGng" : self ? "QLEMld" : "W4DBcy");
  const left = !gift.redeemed && !gift.claimed && !owned;
  return <>
    <Tile title={title} media={<GiftMedia gift={gift} />} inspect={gift.plan ? () => { if (current()) openSettings("nitro"); } : undefined}
      body={<>{description(gift, self, me, owned, note?.message)}
        {left && gift.maxUses > 1 && <div className="chatGiftCount">{t(gift.plan ? "4iHwKT" : "YeLq88", { remaining: gift.maxUses - gift.uses, total: gift.maxUses })}</div>}
        {left && Number.isFinite(gift.expires) && <div className="chatGiftExpiry">{t(self && gift.plan?.agreement ? "P9ZU7b" : "nZBvUR", { hours: Math.max(0, Math.floor((gift.expires - now) / 3600_000)) })}</div>}
        {error && left && <div role="alert">{error}</div>}</>}
      actions={<><Button size="small" submitting={busy} disabled={disabled || busy} variant={props.giftBack && disabled ? "secondary" : "brand"}
        onClick={() => void inspect()}>{t(gift.redeemed ? "BTihou" : gift.styled ? "TiZFqX" : "bUvv1f")}</Button>
        {!self && <GiftBack {...props} primary={disabled} />}
        {owned && <Button size="small" variant="link" icon={InventoryIcon} onClick={() => navigate("/library")}>{t(hidden ? "Wi99Ro" : "+tXad7")}</Button>}</>} />
    {review && <Suspense fallback={<Spinner aria-label={t("ZTNur7")} />}><AcceptGift {...review} custom={note} close={close} /></Suspense>}
  </>;
}
