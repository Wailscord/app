import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Anchor, Button, Scroller, Spinner, TabBar, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { ChevronLargeLeftIcon, ChevronLargeRightIcon, GiftIcon, NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { fetchUserProfile, type UserProfile } from "@/stores/actions/misc";
import { nitroWishlistSku } from "@/stores/actions/wishlist";
import { countdownValues, formatCopy, placeCards, useNitroHomeCards } from "@/stores/marketing";
import { useCurrentUser } from "@/stores/user";
import { BillingWarning } from "@/views/billing/BillingWarning";
import { openGiftSelection } from "@/views/billing/gifting/openGiftSelection";
import { WishlistButton } from "@/views/profile/WishlistButton";
import { NitroMemberHero } from "./NitroMemberHero";
import { NitroPerkCard, useLightTheme, useNitroCredits, type NitroPerk } from "./NitroPerkCard";
import { marketingPerk, perkTabs, useFavoritePerks, useWhatsNewPerks, type FavoritePerk, type PerkTab } from "./nitroPerks";
import { nitroTenure } from "./nitroTenure";
import "./nitroMemberHome.css";

const content = "https://cdn.discordapp.com/assets/content/";
function Header() {
  return <nav className="nm-nav" aria-label={t("Ipxkog")}>
    <Text variant="nitro-sm" color="text-strong" className="nm-brand"><NitroWheelIcon size="md" />{t("Ipxkog")}</Text>
    <div>
      <WishlistButton skuId={nitroWishlistSku} productName={t("lG6a5x")} size="sm" />
      <Button size="small" variant="overlay-secondary" icon={GiftIcon} onClick={openGiftSelection}>{t("Ve9Ge6")}</Button>
    </div>
  </nav>;
}

function Section({ title, heading, perks, highlighted }: { title?: string; heading?: ReactNode; perks: readonly NitroPerk[]; highlighted: string | null }) {
  return <section>
    {heading ?? <Text tag="h2" variant="nitro-sm" color="text-strong">{title}</Text>}
    <div className="nm-grid">{perks.map((perk) => <NitroPerkCard key={perk.id} perk={perk} glowing={perk.id === highlighted} />)}</div>
  </section>;
}

type HomeCards = ReturnType<typeof useNitroHomeCards>;

function BannerHeading({ header }: { header: NonNullable<HomeCards["header"]> }) {
  const values = countdownValues(header);
  const title = formatCopy(header.surface.header, values), subtitle = formatCopy(header.surface.subheader, values);
  const { id, linkText } = header.surface.helpArticle ?? {};
  const article = id && /^\d+$/.test(id) ? `https://support.discord.com/hc/articles/${id}` : undefined;
  if (!title && !subtitle) return null;
  return <div className="nm-bannerHeading">
    {title && <Text tag="h2" variant="nitro-sm" color="text-strong">{title}</Text>}
    {(subtitle || article) && <Text variant="body-md/medium" color="text-subtle">{subtitle}{article && <>
      {subtitle && " "}<Anchor href={article}>{linkText || t("sBp+u0")}</Anchor></>}</Text>}
  </div>;
}

function PerkRail({ label, perks, highlighted }: { label: string; perks: readonly FavoritePerk[]; highlighted: string | null }) {
  const rail = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [edges, setEdges] = useState({ previous: false, next: false });
  function measure() {
    const node = rail.current;
    if (!node) return;
    const x = Math.abs(node.scrollLeft), previous = x > 1, next = x + node.clientWidth < node.scrollWidth - 1;
    setEdges((old) => old.previous === previous && old.next === next ? old : { previous, next });
  }
  useEffect(() => {
    if (!rail.current) return;
    const observer = new ResizeObserver(measure);
    observer.observe(rail.current);
    return () => observer.disconnect();
  }, []);
  function scroll(direction: number) {
    const node = rail.current;
    if (!node) return;
    const sign = getComputedStyle(node).direction === "rtl" ? -1 : 1;
    node.scrollBy({ left: direction * sign * node.clientWidth, behavior: reduced ? "auto" : "smooth" });
  }
  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const cards = Array.from(event.currentTarget.children);
    const index = cards.findIndex((card) => card.contains(event.target as Node));
    const forward = (event.key === "ArrowRight") !== (getComputedStyle(event.currentTarget).direction === "rtl");
    const next = cards[index + (forward ? 1 : -1)];
    if (index < 0 || !(next instanceof HTMLElement)) return;
    event.preventDefault();
    next.focus();
  }
  return <div className="nm-railWrapper">
    {edges.previous && <Button className="nm-previous" variant="overlay-secondary" icon={ChevronLargeLeftIcon} aria-label={t("vgfxaA")} onClick={() => scroll(-1)} />}
    <div ref={rail} className="nm-rail" role="group" aria-label={label} onScroll={measure} onKeyDown={move}>
      {perks.map((perk) => <NitroPerkCard key={perk.id} perk={perk} className="nm-railCard" glowing={perk.id === highlighted} />)}
    </div>
    {edges.next && <Button className="nm-next" variant="overlay-secondary" icon={ChevronLargeRightIcon} aria-label={t("XiOHRX")} onClick={() => scroll(1)} />}
  </div>;
}

function Favorites({ perks, highlighted }: { perks: readonly FavoritePerk[]; highlighted: string | null }) {
  const [tab, setTab] = useState<PerkTab>(() => perks.find(({ id }) => id === highlighted)?.tabs[0] ?? "bestof");
  const items = perkTabs.map(([id, label]) => ({ id, label: t(label) }));
  const filterName = items.find(({ id }) => id === tab)?.label ?? "";
  return <section>
    <Text tag="h2" variant="nitro-sm" color="text-strong">{t("Uh3+CA")}</Text>
    <TabBar className="nm-tabs" type="top-pill" aria-label={t("Uh3+CA")} items={items} selected={tab}
      onSelect={(id) => setTab(items.find((item) => item.id === id)?.id ?? tab)} />
    <PerkRail key={tab} label={t("akg5nT", { filterName })} perks={perks.filter(({ tabs }) => tabs.includes(tab))} highlighted={highlighted} />
  </section>;
}

function GiftSection() {
  return <section className="nm-gift">
    <div>
      <Text tag="h2" variant="heading-xxl/semibold" color="text-strong">{t("Ve9Ge6")}</Text>
      <Text variant="body-md/medium">{t("yQ06u1")}</Text>
      <Button variant="secondary" icon={GiftIcon} onClick={openGiftSelection}>{t("Ve9Ge6")}</Button>
    </div>
    <img alt="" loading="lazy" src={proxied(`${content}577cd1f06ad2e0559c8a531a20a840448c66d6a6251f5c0bac311ceba4d37396.png`)} />
  </section>;
}

function useOwnProfile(): { profile?: UserProfile; settled: boolean } {
  const id = useCurrentUser()?.id;
  const [state, setState] = useState<{ profile?: UserProfile; settled: boolean }>({ settled: false });
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    fetchUserProfile(id, { signal: controller.signal }).then((profile) => { if (!controller.signal.aborted) setState({ profile, settled: true }); },
      () => { if (!controller.signal.aborted) setState({ settled: true }); });
    return () => controller.abort();
  }, [id]);
  return state;
}

function Perks({ profile, search }: { profile?: UserProfile; search: string }) {
  const params = new URLSearchParams(search);
  const highlighted = params.get("perk"), target = highlighted || params.get("section");
  const root = useRef<HTMLDivElement>(null);
  const light = useLightTheme(), reduced = useReducedMotion(), credits = useNitroCredits();
  const tenure = profile && nitroTenure(profile, credits);
  const builtIn = useWhatsNewPerks(tenure, credits, reduced);
  const favorites = useFavoritePerks(tenure, light, builtIn);
  const { header, banner, whatsNew, rewards } = useNitroHomeCards();
  const card = (component: HomeCards["rewards"][number]) => marketingPerk(component, light, reduced);
  useEffect(() => {
    if (!target) return;
    root.current?.querySelector(`#${CSS.escape(target)}`)?.scrollIntoView({ block: highlighted ? "center" : "start", inline: "center",
      behavior: reduced ? "auto" : "smooth" });
  }, [target, highlighted, reduced]);
  return <div ref={root} className="nm-sections">
    {header && banner.length > 0 && <div id={`nitro-perk-section-${header.id}`}>
      <Section heading={<BannerHeading header={header} />} perks={banner.map(card)} highlighted={highlighted} /></div>}
    <Section title={t("Aw5DRm")} perks={placeCards(builtIn, whatsNew, card)} highlighted={highlighted} />
    {rewards.length > 0 && <Section title={t("NG1e6l")} perks={placeCards([], rewards, card)} highlighted={highlighted} />}
    <Favorites perks={favorites} highlighted={highlighted} />
    <GiftSection />
  </div>;
}

export function NitroMemberHome({ search }: { search: string }) {
  const { profile, settled } = useOwnProfile();
  const light = useLightTheme();
  return <Scroller className="nm-page" type="auto" aria-label={t("Ipxkog")}>
    <img className="nm-gradient" alt="" src={proxied(light ? "/assets/2ee0f277372e56e4.svg" : "/assets/3ebfa123a3805f56.svg")} />
    <Header />
    <BillingWarning />
    {settled ? <>
      <NitroMemberHero />
      <Perks key={search} profile={profile} search={search} />
      <img className="nm-illustration" alt={t("X4IxWL")} width={112} height={85} src={proxied("/assets/cd2be35d285d4675.svg")} />
    </> : <div className="nm-loading"><Spinner aria-label={t("pfChQr")} /></div>}
  </Scroller>;
}
