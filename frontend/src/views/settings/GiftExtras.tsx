import { useEffect, useState } from "react";
import { Button, Heading, Text } from "@/components/common";
import { CloudIcon, ClydeIcon, GiftIcon, ScreenIcon, ServerGridIcon, SparklesIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { fetchGiftingBadge, giftRetailers, type GiftingBadge } from "@/stores/actions/giftExtras";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser } from "@/stores/user";
import { useSettingsNavigation } from "./navigation";
import { Category } from "./ui";
import "./giftExtras.css";

interface GiftProps { session: PrivatePanelSession }

function whenCurrent(session: PrivatePanelSession, action: () => void) {
  try { session.assertCurrent(); } catch { return; }
  action();
}

export function GiftMarketingBanner({ session }: GiftProps) {
  const { navigate } = useSettingsNavigation();
  const user = useCurrentUser();
  const bucket = useExperimentBucket("2026-10-gift-cards-in-app-marketing");
  const retailers = giftRetailers(bucket, user?.id === session.account ? user.store_country?.country : undefined);
  if (!retailers) return null;

  const open = (url: string) => whenCurrent(session, () => openContentLink(url));
  return <Category id="gift-cards">
    <div className="giftRetailBanner">
      <div className="giftRetailContent">
        <Heading variant="heading-lg/semibold">{t("Ja5Q8Z")}</Heading>
        <div className="giftRetailFeatures">
          <Text variant="body-xs/normal"><ServerGridIcon size="xxs" aria-hidden /><span>{t("9xo1g9")}</span></Text>
          <Text variant="body-xs/normal"><CloudIcon size="xxs" aria-hidden /><span>{t("I5UWh9")}</span></Text>
          <Text variant="body-xs/normal"><GiftIcon size="xxs" aria-hidden /><span>{tx("ZuneBP", {
            $link: (label, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={() => whenCurrent(session, () => navigate("billing"))}>{label}</button>,
          })}</span></Text>
          <Text variant="body-xs/normal"><ScreenIcon size="xxs" aria-hidden /><span>{tx("UwYHGm", {
            $link: (label, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={() => open("https://discord.com/gift-cards")}>{label}</button>,
          })}</span></Text>
        </div>
        <div className="giftRetailActions">{retailers.map(([name, url]) =>
          <Button key={name} variant="overlay-primary" size="small" onClick={() => open(url)}>{name}</Button>)}
        </div>
      </div>
      <div className="giftRetailArt" aria-hidden="true">
        <div><ClydeIcon size="custom" width={64} height={48} /></div>
        <div><GiftIcon size="custom" width={56} height={56} /></div>
        <SparklesIcon size="md" />
      </div>
    </div>
  </Category>;
}

function BadgeMeter({ badge }: { badge: GiftingBadge }) {
  const { current, next, remaining, threshold, count, percent } = badge;
  const label = t("iIpfQe", { threshold, count: next ? count : threshold });
  return <div className="giftBadgeMeter">
    {current?.icon && <div className="giftBadgeIcon"><img src={proxied(current.icon)} alt="" /></div>}
    <div className="giftBadgeMeterContent">
      <Text variant="body-md/medium" color="text-strong">{next
        ? t("XTX3OO", { count: remaining, nextTier: next.name })
        : t("LnsdbK", { currentTier: current?.name ?? "" })}</Text>
      <div className="giftBadgeTrack" role="progressbar" aria-label={t("sFokBp")} aria-valuenow={percent} aria-valuetext={label}>
        <div style={{ width: `${percent}%` }} />
      </div>
      <Text variant="body-xs/normal" color="text-muted" className="giftBadgeLabel">{label}</Text>
    </div>
    {next?.icon && <div className="giftBadgeIcon"><img src={proxied(next.icon)} alt="" /></div>}
  </div>;
}

export function GiftingBadgeProgress({ session, onGift }: GiftProps & { onGift(): void }) {
  const [badge, setBadge] = useState<GiftingBadge>();
  useEffect(() => {
    let active = true;
    fetchGiftingBadge(session).then((result) => {
      if (active) setBadge(result);
    }, () => {
      if (active) setBadge(undefined);
    });
    return () => { active = false; };
  }, [session]);
  if (!badge) return null;
  return <Category id="gifting-badge" title={t("sFokBp")}>
    <div className="giftBadgeCard">
      <div className="giftBadgeContent">
        {badge.count > 0 && <><BadgeMeter badge={badge} /><div className="giftBadgeDivider" /></>}
        <div className="giftBadgeGrid">{badge.tiers.map((tier) =>
          <div className="giftBadgeTier" key={tier.key} aria-current={tier === badge.current ? "step" : undefined}>
            {tier.icon && <img src={proxied(tier.icon)} alt="" />}
            <div className="giftBadgeCopy">
              <Text variant="body-sm/semibold" color="text-subtle">{tier.name}</Text>
              <Text variant="body-xs/normal" color="text-muted">{t("qvx9E4", { count: tier.threshold })}</Text>
            </div>
          </div>)}
        </div>
        <Text variant="body-xs/normal" color="text-muted" className="giftBadgeDisclaimer">{t("4Yp0mI")}</Text>
      </div>
      <div className="giftBadgeActions"><Button icon={GiftIcon} onClick={() => whenCurrent(session, onGift)}>{t("DZnomS")}</Button></div>
    </div>
  </Category>;
}
