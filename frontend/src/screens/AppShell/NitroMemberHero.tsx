import { useEffect, useState, type ReactNode } from "react";
import { Anchor, Avatar, Button, Text, Tooltip } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t, tx, type MessageKey } from "@/i18n";
import { GiftIcon, NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { subscriptionInventory } from "@/stores/actions/billing";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useCurrentUser } from "@/stores/user";
import { avatarDecorationURL, displayName, userAvatarURL } from "@/utils";
import { billingMoney } from "@/views/billing/data";
import { openGiftSelection } from "@/views/billing/gifting/openGiftSelection";
import { TrialSharing } from "@/views/billing/TrialSharing";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { CancelFlow } from "@/views/nitroSubscription/CancelFlow";
import { creditEnds, freeWeekDays, useNitroCredit } from "@/views/nitroSubscription/credit";
import { churnOffer, discountedPrice, loadNitroMembership, type NitroMembership, type UserDiscountOffer } from "@/views/nitroSubscription/data";
import { SubscriptionStatus, type NitroSubscription } from "@/views/nitroSubscription/model";
import { StyledName } from "@/views/profile/StyledName";
import { onReverseTrial } from "@/views/settings/nitroCreditAccess";
import { openSettings } from "@/views/settings/store";
import "./nitroMemberHero.css";

const ownSubscription = 1;
const content = "https://cdn.discordapp.com/assets/content/";
const trinkets = [
  ["wumpus", "46e72137fc3631c8024b00c33dbab5cf45740d4ab35f77bd96517830e727d0c5"],
  ["bolt", "ae5638c61a572593c6b03b92e80d3846e0cfe7a9e893f3faf05aecd670a4017d"],
  ["hammer", "b39a5f2755e6da320fce10c8a4a10bdebef9926b671256b1681976198c5656d4"],
  ["key", "7c23a220a6f31150648930e2ebb435aa7cc89ad57895275bed6f1900869f4de0"],
  ["star", "0b1a59149e615fc048010a3c7f109f8695c8b2004712e99417fcb0dec43fcb44"],
] as const;

function greeting(hour: number): MessageKey {
  if (hour >= 5 && hour < 12) return "Wvc/I+";
  return hour >= 12 && hour < 17 ? "d+0STx" : "CqsxKI";
}

function Frame({ children }: { children: ReactNode }) {
  return <section className="nm-hero">
    <div className="nm-greeting">{children}</div>
    <div className="nm-trinkets" aria-hidden>{trinkets.map(([id, hash]) => <img key={id} alt="" className={`nm-${id}`} src={proxied(`${content}${hash}.png`)} />)}</div>
  </section>;
}

const Pill = ({ text }: { text: string }) => <Text tag="span" className="nm-pill" variant="body-sm/semibold" color="none">{text}</Text>;
const GiftNitro = () => <Button variant="secondary" icon={GiftIcon} onClick={openGiftSelection}>{t("3KomGa")}</Button>;

function useCountdown(end: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((end - now) / 1000));
  return [Math.floor(seconds / 86_400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
}

const units = ["ixASa2", "8sNvNn", "Gv6kP/", "JhaiLW"] as const;
function Countdown({ ends }: { ends: string }) {
  const values = useCountdown(Date.parse(ends));
  return <div className="nm-countdown" role="timer" aria-live="off">
    <Text variant="body-sm/semibold" color="text-strong">{t("/ARFVE")}</Text>
    <div>{units.map((key, index) => <div key={key}>
      <span>{[...String(values[index]).padStart(2, "0")].map((digit, place) => <Text key={place} tag="span" variant="body-lg/semibold" color="text-strong">{digit}</Text>)}</span>
      <Text variant="body-xs/semibold" color="text-strong">{t(key)}</Text>
    </div>)}</div>
  </div>;
}

interface Winback { session: PrivatePanelSession; membership: NitroMembership; offer: UserDiscountOffer }
function useWinback() {
  const user = useCurrentUser(), [winback, setWinback] = useState<Winback>();
  const source = (user?.premium_state as { premium_source?: number } | undefined)?.premium_source;
  const paid = !!user && (source == null || source === ownSubscription), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!paid) return;
    let mounted = true;
    const load = async () => {
      const session = privatePanelSession(() => mounted);
      const subscription = (await subscriptionInventory(session)).find((row) => row.type === 1 && row.status === SubscriptionStatus.CANCELED);
      const offer = subscription && await churnOffer(session);
      return offer && { session, offer, membership: await loadNitroMembership(session, subscription as NitroSubscription) };
    };
    load().then((found) => { if (mounted) setWinback(found || undefined); }, () => { });
    return () => { mounted = false; };
  }, [paid, user?.id, attempt]);
  return { winback, reload: () => setAttempt(attempt + 1) };
}

function WinbackHero({ winback: { session, membership, offer }, reload }: { winback: Winback; reload(): void }) {
  const [claiming, setClaiming] = useState(false);
  const price = discountedPrice(membership, offer), { discount } = offer;
  return <Frame>
    {offer.expires_at && <Countdown ends={offer.expires_at} />}
    <Text tag="h1" variant="nitro-lg" color="text-strong">{t("3yZP0G", { percent: Number(discount.amount) })}</Text>
    {price && <Text variant="body-md/medium">{t("3Q4wCy", { discountedPrice: billingMoney(price.discounted, membership.subscription.currency),
      billingPeriod: t(discount.user_usage_limit_interval === 4 ? "tfqrhj" : "FPybU7"), numMonths: discount.user_usage_limit_interval_count })}</Text>}
    <div className="nm-actions"><Button variant="expressive" icon={NitroWheelIcon} onClick={() => setClaiming(true)}>{t("zrCzVB")}</Button><GiftNitro /></div>
    <TrialSharing />
    {claiming && <CancelFlow session={session} membership={membership} initialStep="discount" close={(changed) => { setClaiming(false); if (changed) reload(); }} />}
  </Frame>;
}

function TrialHero() {
  const credit = useNitroCredit(true);
  return <Frame>
    <Pill text={t("yhldRB")} />
    {credit && <Text tag="h1" variant="nitro-lg" color="text-strong">{t("FwjP6W", { days: freeWeekDays(credit) })}</Text>}
    <Text variant="body-md/medium">{t("Jf8KrT")}</Text>
    <div className="nm-actions"><Button variant="expressive" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("2+luBl")}</Button>
      <Button variant="secondary" onClick={() => openSettings("subscriptions")}>{t("Af7ye6")}</Button></div>
  </Frame>;
}

function Greeting() {
  const user = useCurrentUser(), credit = useNitroCredit();
  const reduced = useReducedMotion();
  if (!user) return null;
  const name = displayName(user);
  return <Frame>
    {credit && <Tooltip position="right" text={tx("yR+oDD", { $link: (children, key) =>
      <Anchor key={key} href="https://support.discord.com/hc/articles/26362805097623">{children}</Anchor> })}>
      <div tabIndex={0} className="nm-pillTarget"><Pill text={creditEnds(credit)} /></div></Tooltip>}
    <Text tag="h1" variant="nitro-md" color="text-default">{t(greeting(new Date().getHours()))}</Text>
    <div className="nm-identity">
      <Avatar size={56} src={userAvatarURL(user, !reduced, 112)} decoration={avatarDecorationURL(user.avatar_decoration_data?.asset, 96, !reduced)} aria-label={name} />
      <Text variant="heading-xxl/semibold" className="nm-displayName"><StyledName name={name} styles={user.display_name_styles} effects animated={!reduced} /></Text>
    </div>
    {credit && <div className="nm-actions"><Button variant="expressive" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("2pG5Ga")}</Button><GiftNitro /></div>}
    <TrialSharing />
  </Frame>;
}

export function NitroMemberHero() {
  const { winback, reload } = useWinback();
  if (onReverseTrial(useCurrentUser())) return <TrialHero />;
  return winback ? <WinbackHero winback={winback} reload={reload} /> : <Greeting />;
}
