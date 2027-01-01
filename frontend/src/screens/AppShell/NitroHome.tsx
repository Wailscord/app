import { useEffect, useRef, useState, type RefObject } from "react";
import { Anchor, Button, Scroller, Text } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { BoostGemIcon, CheckmarkSmallBoldIcon, ChevronSmallDownIcon, GiftIcon, LinkExternalSmallIcon, NitroWheelIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useCurrentUser } from "@/stores";
import { nitroWishlistSku } from "@/stores/actions/wishlist";
import { BillingWarning } from "@/views/billing/BillingWarning";
import { openGiftSelection } from "@/views/billing/gifting/openGiftSelection";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import { NitroOrbsSection, openNitroPurchase } from "@/views/nitroOrbs";
import { basicSKU, nitroSKU, useNitroOffer } from "@/views/nitroSubscription/offers";
import { WishlistButton } from "@/views/profile/WishlistButton";
import { openSettings } from "@/views/settings/store";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { comparisonGroups, currentNitroPlan, planNames, plans, planStatus, type NitroPlan } from "./NitroCatalog";
import { NitroPlanCards } from "./NitroPlans";
import { NitroPlanTable } from "./NitroPlanTable";
import { cardPlans, listPrice, loadNitroPlans, priceText } from "./nitroPlanPrices";
import { useShopRequest } from "./useShopRequest";
import { NitroMemberHome } from "./NitroMemberHome";
import { NitroPitch, OfferPill, SubscribeButton } from "./NitroPitch";
import { NitroTrinkets } from "./NitroTrinkets";
import { FavoritePerks, SmallerPlanNotice } from "./NitroSettingsPerks";
import "./NitroHome.css";

const sections = [
  { id: "nitro-home", label: "uGRXjS" },
  { id: "nitro-new", label: "mfcR/v" },
  { id: "nitro-best", label: "xQKkE8" },
  { id: "nitro-plans", label: "wyNMnm" },
  { id: "nitro-compare", label: "pwD7If" },
] as const;

type Section = typeof sections[number]["id"];

function jumpTo(section: Section) {
  document.getElementById(section)?.scrollIntoView({ block: "start" });
}

function NitroNavigation({ settings }: { settings: boolean }) {
  const signedIn = useCurrentUser() != null;
  const nav = useRef<HTMLElement>(null);
  const [active, setActive] = useState<Section>("nitro-home");
  useEffect(() => {
    const header = nav.current;
    if (!header) return;
    const root = header.parentElement;
    const visible = new Set<string>();
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) visible.add(target.id);
        else visible.delete(target.id);
      }
      const first = sections.find(({ id }) => visible.has(id));
      if (first) setActive(first.id);
    }, { root, rootMargin: `-${header.offsetHeight}px 0px 0px` });
    for (const { id } of sections) {
      const section = document.getElementById(id);
      if (section) observer.observe(section);
    }
    return () => observer.disconnect();
  }, []);
  return <nav ref={nav} className="nitro-nav" aria-label={t("O9MiXY")}>
    <NitroWheelIcon aria-label={t("Ipxkog")} />
    <div>{sections.filter(({ id }) => !settings || id !== "nitro-new").map(({ id, label }) => <button key={id} className="wc-focus-ring" aria-controls={id}
      aria-current={active === id ? "location" : undefined} onClick={() => jumpTo(id)}><Text tag="span" variant="body-sm/medium" color="text-strong">{t(label)}</Text></button>)}</div>
    <div className="nitro-nav-actions">
      {signedIn && <WishlistButton skuId={nitroWishlistSku} productName={t("lG6a5x")} size="sm" />}
      <Button size="small" variant="overlay-secondary" icon={GiftIcon} onClick={openGiftSelection}>{t("Ve9Ge6")}</Button>
    </div>
  </nav>;
}

function Hero({ plan, signedIn, cheapest }: { plan: NitroPlan; signedIn: boolean; cheapest?: string }) {
  return <section id="nitro-home" className="nitro-hero">
    <BillingWarning />
    <div className="nitro-headline">
      <NitroTrinkets />
      {plan ? <Text variant="body-md/semibold" color="text-strong">{planStatus(plan)}</Text> : signedIn && <OfferPill />}
      <h1>{t(plan ? "83Pukx" : "YCZldK")}</h1>
      {!plan && signedIn ? <NitroPitch cheapest={cheapest} /> : <div className="nitro-actions">
        <Button onClick={() => jumpTo(plan ? "nitro-best" : "nitro-plans")}>{t(plan ? "xQKkE8" : "vLz3Zs")}</Button>
        <Button variant="secondary" onClick={() => jumpTo("nitro-compare")}>{t("DbPgAd")}</Button>
      </div>}
    </div>
  </section>;
}

interface Perk {
  title: MessageKey;
  description: MessageKey;
  preview?: string;
  wide?: boolean;
  settings?: "profiles" | "appearance";
}

const whatsNew: Perk[] = [
  { title: "OLtTrt", description: "di/pXR", wide: true },
  { title: "acc6h6", description: "HKWdjj", preview: "707aa6cdb55e6cb15a47fb11adf8f2831a7ca23f014da397c787c6c1ed7ea0e0.png" },
  { title: "I9TYMg", description: "HMSHeH", preview: "/assets/27e5bfe55cd9ceac.png" },
];
const bestOf: Perk[] = [
  { title: "Ij3Zmv", description: "UsOUxY", settings: "profiles", wide: true, preview: "b1476d645dd5e91c5ce647dcaa93964348a69e91306f74d19384330afd07ad94.png" },
  { title: "Wme3nX", description: "/aAIqV", settings: "appearance", wide: true, preview: "14a4e932f2091109eafab5febe77a0adb77ed2e811abdd59bd28c8b8ba0d50e8.png" },
  { title: "zY5PPb", description: "R5Xag2", preview: "dd32ed38e28109d89cc6d785f682cb0791307c378333c9b022bfe6a69dd0f94b.png" },
  { title: "6b3ydG", description: "Y+IJyg", preview: "4d379ffac2c0b98c7b2e790c9800a35916cea7915569758b57b3d1f7f9b91682.png" },
];

function Perks({ title, perks }: { title: MessageKey; perks: Perk[] }) {
  return <>
    <Text tag="h2" variant="nitro-md" color="text-strong">{t(title)}</Text>
    <div className="nitro-grid">{perks.map(({ title, description, wide, preview, settings }) => <article key={title} className={wide ? "nitro-wide" : undefined}>
      <div className="nitro-copy">
        <Text tag="h3" variant="heading-xl/semibold" color="text-strong">{t(title)}</Text>
        <Text tag="p" color="text-subtle">{t(description)}</Text>
        {settings && <Button variant="secondary" onClick={() => openSettings(settings)}>
          {t(settings === "profiles" ? "Ip9nBS" : "iHH+ky")}
        </Button>}
      </div>
      {preview ? <img alt="" loading="lazy" src={proxied(preview.startsWith("/") ? preview : `https://cdn.discordapp.com/assets/content/${preview}`)} />
        : <div className="nitro-style" aria-hidden><span>{t("KIelex")}</span></div>}
    </article>)}</div>
  </>;
}

function PlanSection({ plan, listings }: { plan: NitroPlan; listings?: readonly BoostPlan[] }) {
  return <section id="nitro-plans">
    <Text tag="h2" variant="nitro-md" color="text-strong">{t("vLz3Zs")}</Text>
    <NitroPlanCards plan={plan} listings={listings} />
    <div className="nitro-actions">
      <Button variant="secondary" onClick={() => openSettings("subscriptions")}>{t("hqyhKQ")}</Button>
      <Anchor className="nitro-discord wc-focus-ring" href="https://discord.com/nitro">{t("8L5bZG")}<LinkExternalSmallIcon size="xs" /></Anchor>
    </div>
  </section>;
}

function ComparisonTable({ title, listings, pill = false }: { title: MessageKey; listings?: readonly BoostPlan[]; pill?: boolean }) {
  const popular = useNitroOffer().trial ? "IBYG5U" : "TR2B4T";
  const included = <CheckmarkSmallBoldIcon aria-label={t("tq+6t/")} />;
  const excluded = <XSmallIcon aria-label={t("l4qZrp")} color="var(--icon-muted)" />;
  return <>
    <Text tag="h2" variant="nitro-md" color="text-strong">{t(title)}</Text>
    <div className="nitro-tableFrame"><div className="nitro-tableColumn" aria-hidden>{pill && <Text tag="span" className="nitro-popular" variant="body-xs/semibold" color="none">{t(popular)}</Text>}</div><table aria-label={t(title)}>
      <thead><tr><th scope="col"><Text tag="span" variant="heading-xl/semibold" color="text-strong">{t("ED4UVD")}</Text></th>
        {plans.map(({ id }) => <th key={id} scope="col">
          <Text tag="span" variant="heading-xs/semibold" color="text-strong" className="nitro-column"><NitroWheelIcon size="refresh_sm" aria-hidden />{t(id === "basic" ? "tUbSDK" : planNames[id])}</Text>
          <Text tag="span" variant="heading-xs/semibold" color="text-strong">{priceText(listPrice(listings, cardPlans[id === "basic" ? basicSKU : nitroSKU].month))}</Text>
        </th>)}
      </tr></thead>
      {comparisonGroups().map(({ title, rows }) => <tbody key={title}>
        <tr><th scope="rowgroup" colSpan={3}>{t(title)}</th></tr>
        {rows.map(({ label, values, details, uploads, basic }) => <tr key={label}>
          <th scope="row">{details ? <details>
            <summary className="wc-focus-ring">{t(label, values)}<ChevronSmallDownIcon size="xs" /></summary>
            <Text tag="p" variant="body-sm/normal" color="text-subtle">{t(details)}</Text>
          </details> : t(label, values)}</th>
          <td>{uploads ? t("M6qV8j") : basic ? included : excluded}</td>
          <td>{uploads ? t("EaBfeq") : included}</td>
        </tr>)}
      </tbody>)}
    </table></div>
  </>;
}

export function MemberComparison() {
  const { data } = useShopRequest(loadNitroPlans);
  return <ComparisonTable title="dnVvQS" listings={data} />;
}

function Comparison({ listings, settings }: { listings?: readonly BoostPlan[]; settings: boolean }) {
  return <section id="nitro-compare" className="nitro-comparison">
    {settings ? <NitroPlanTable title="FIbMh9" /> : <ComparisonTable title="DbPgAd" listings={listings} pill />}
    <Text tag="h2" variant="nitro-md" color="text-strong">{t("GILiH7")}</Text>
    <div className="nitro-faq">
      <details><summary className="wc-focus-ring">{t("C4J8UB")}<ChevronSmallDownIcon /></summary>
        <p>{t("GwnFO5")}</p>
        <Button size="small" variant="secondary" icon={BoostGemIcon} onClick={() => openSettings("server-boost")}>{t("Nn1lJy")}</Button>
      </details>
      <details><summary className="wc-focus-ring">{t("kMVGsC")}<ChevronSmallDownIcon /></summary><p>{t("yaOZ4T")}</p></details>
      <details><summary className="wc-focus-ring">{t("5LD2+B")}<ChevronSmallDownIcon /></summary>
        <p>{t("jHqrJW")}</p>
        <Anchor href="https://discord.com/nitro">{t("6yQhpR")} <LinkExternalSmallIcon size="xs" /></Anchor>
      </details>
    </div>
  </section>;
}

function Footer({ plan, away }: { plan: NitroPlan; away: boolean }) {
  return <>
    <section className="nitro-footer"><div><NitroTrinkets footer /><Text tag="h2" variant="nitro-md" color="text-strong">{t("lEw32m")}</Text></div></section>
    <div className="nitro-floating" data-shown={away || undefined} inert={!away}><div>
      {plan ? <Button variant="expressive" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("IJI7yk")}</Button> : <SubscribeButton short />}
      <Button variant="secondary" icon={GiftIcon} onClick={openGiftSelection}>{t("Ve9Ge6")}</Button>
    </div></div>
  </>;
}

function usePlansAway(page: RefObject<HTMLElement | null>) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const visible = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) visible.add(target);
        else visible.delete(target);
      }
      setAway(visible.size === 0);
    });
    for (const section of page.current?.querySelectorAll("#nitro-home, #nitro-plans") ?? []) observer.observe(section);
    return () => observer.disconnect();
  }, [page]);
  return away;
}

function NitroMarketing({ search, plan, signedIn, settings }: { search: string; plan: NitroPlan; signedIn: boolean; settings: boolean }) {
  const page = useRef<HTMLDivElement>(null);
  const { data: listings } = useShopRequest(loadNitroPlans);
  const away = usePlansAway(page);
  return <Scroller ref={page} className="nitro-page" type="auto" aria-label={t("Ipxkog")}>
    <NitroNavigation settings={settings} />
    {settings && signedIn && <SmallerPlanNotice />}
    <Hero plan={plan} signedIn={signedIn} cheapest={priceText(listPrice(listings, cardPlans[basicSKU].month))} />
    <NitroOrbsSection search={search} />
    {settings ? <FavoritePerks /> : <>
      <section id="nitro-new"><Perks title="LRmNAl" perks={whatsNew} /></section>
      <section id="nitro-best"><Perks title="EnzW2H" perks={bestOf} /></section>
    </>}
    <PlanSection plan={plan} listings={listings} />
    <Comparison listings={listings} settings={settings} />
    {signedIn && <Footer plan={plan} away={away} />}
  </Scroller>;
}

export function NitroHome({ search = "", settings = false }: { search?: string; settings?: boolean }) {
  const user = useCurrentUser();
  const hidden = useStreamerMode(hidePersonalInformation);
  const plan = hidden ? null : currentNitroPlan(user);
  const signedIn = user != null && !hidden;
  if (plan === "nitro") return <NitroMemberHome search={search} />;
  return <NitroMarketing search={search} plan={plan} signedIn={signedIn} settings={settings} />;
}
