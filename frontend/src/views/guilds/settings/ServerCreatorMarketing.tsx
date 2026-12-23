import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, Spinner } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t, tx } from "@/i18n";
import { ChevronLargeLeftIcon, ChevronLargeRightIcon } from "@/icons";
import { openContentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { promoPageURL } from "@/stores/actions/serverCreatorBasic";
import { snowflake } from "@/utils/snowflake";

interface Quote { guild_id: string; quote: string; quote_attribution: string; quote_attribution_title?: string }
interface Page { data?: { slug?: string; store_page?: { guild?: { name?: string; icon_hash?: string };
  role_subscription?: { subscriber_count?: number; benefit_emojis?: { id: string; name: string; animated: boolean; roles: string[] }[];
    group_listings?: { subscription_listings: { role_id: string }[] }[] } } } }
export interface Marketing { sections?: { type: string; creators?: Quote[] }[] }
const image = (hash: string, type = "svg") => proxied(`https://cdn.discordapp.com/assets/content/${hash}.${type}`);
const creators = {
  host: "616d1cee53887a0fe45c2edadf117628a371c533d3f5d9286f2ba35c91522da9",
  crowd: ["78cba2443c05dc9f34e8ca3fb6e712bfdce5d53a13138c8e87bcadfbc15820ee", "da3007963eae8eac5f873bcd2d7cdc73336d48f7ed1b29e932901e5959ec6e66",
    "dac046ded407c84d01ed136fc87172386424c5a7557f2f9606ec6944c1f19433", "9f5be3ad7fa0c976063e59ffa9538feec7afb18aa57d4801c0ef18aab1c1340d"],
};

function Featured({ session, quotes }: { session: PrivatePanelSession; quotes: Quote[] }) {
  const [index, set] = useState(0);
  const reduced = useReducedMotion();
  const quote = quotes[index % quotes.length];
  const id = quote?.guild_id;
  const load = useCallback(() => session.request<Page>("GET", `/index/servers/${id}`), [session, id]);
  const { data: result, loading } = useShopRequest(snowflake(id) ? load : null);
  useEffect(() => {
    if (reduced || quotes.length < 2) return;
    const timer = window.setTimeout(() => set((i) => i + 1), 7000);
    return () => clearTimeout(timer);
  }, [quotes.length, reduced, index]);
  const page = result?.data?.store_page, name = page?.guild?.name, icon = page?.guild?.icon_hash;
  const url = promoPageURL(result?.data?.slug);
  const roles = page?.role_subscription;
  const ids = new Set(roles?.group_listings?.flatMap((group) => group.subscription_listings.map((item) => item.role_id)));
  const emojis = roles?.benefit_emojis?.filter((item) => snowflake(item.id) && item.roles.some((role) => ids.has(role))) ?? [];
  if (!quote || !snowflake(id)) return null;
  return <section><h2>{t("tJp+QV")}</h2>
    {loading ? <Spinner aria-label={t("pfChQr")} /> : name && icon && /^(a_)?[a-f0-9]{32}$/.test(icon) && <article className="creatorQuote">
      <img alt="" width={60} height={60} src={proxied(`https://cdn.discordapp.com/icons/${id}/${icon}.webp?size=64`)} />
      <h3>{name}</h3>{roles?.subscriber_count != null && <span>{roles.subscriber_count} {t("3NNXPW")}</span>}
      <blockquote>{quote.quote}</blockquote>
      <p>{t("m0b6Kj", { attributionName: quote.quote_attribution, attributionTitle: quote.quote_attribution_title ?? t("pclUFJ") })}</p>
      {emojis.length > 0 && <div>{t("wg53L8")} {emojis.slice(0, 4).map((emoji) => <img key={emoji.id} alt={emoji.name} width={28} height={28}
        src={proxied(`https://cdn.discordapp.com/emojis/${emoji.id}.${emoji.animated && !reduced ? "gif" : "webp"}`)} />)}{emojis.length > 4 && `+${emojis.length - 4}`}</div>}
      <Button variant="secondary" disabled={!url} onClick={() => url && openContentLink(url)}>{t("mQ2IGa")}</Button>
    </article>}
    {quotes.length > 1 && <div className="creatorPages">{([[quotes.length - 1, "FAmEgm", ChevronLargeLeftIcon], [1, "Fa8W1W", ChevronLargeRightIcon]] as const).map(([step, label, Arrow]) =>
      <button key={label} type="button" className="wc-focus-ring" aria-label={t(label)} onClick={() => set((i) => i + step)}><Arrow size="lg" /></button>)}</div>}
  </section>;
}

function HowItWorks() {
  const steps = [
    ["d2c633fd607c496cdbea503f675ed9ebde4b63b5081dd24d7dff0aa41c955f8c", "lT0ZNS"],
    ["030b78d0bbaa01f4a5ac598d3f754b28549d4e193eac65d35fdfc8e234b46bdd", "ihN2Wb"],
    ["626490b448319f4aee61d71304a93ed09e650b86527f9ed2fee75b3f2ee31b11", "c8krDQ"],
  ] as const;
  return <section><h2>{t("R9rNIk")}</h2><div className="creatorSteps">
    {steps.map(([src, key]) => <div key={key}><img alt="" src={image(src)} />{t(key)}</div>)}
  </div>{tx("oxW30N", { creatorPortalUrl: "https://discord.com/creators" })}</section>;
}

function Benefits() {
  return <section><h2>{t("1QHJaW")}</h2><div className="creatorBenefits">
    <div>{t("9CdmS8")}<div className="creatorIncome"><div>{t("TXPK7B")}<strong>{t("LdjJG5")}</strong></div><img width={42} height={42} alt={t("NgjpTL")} src={image(creators.host, "png")} /></div>
      <div className="creatorAvatars" role="img" aria-label={t("P2B/0W")}>{creators.crowd.map((src) => <img key={src} width={42} height={42} alt="" src={image(src, "png")} />)}</div></div>
    <div>{t("qsKRUQ")}<img width="45%" alt={t("+gd9QQ")} src={image("fbc817a846318722848088cd360a827f1e14c8473a776c8878467875efcb7d16")} /></div>
    <div><span><strong>90%</strong>{t("AewsXD")}</span><img width="40%" alt={t("fD9Wv1")} src={image("c494d5a1dc1ebcb2d794d9406f673197316cdeefe60edbbdcf69b8ffd89a4e58")} /></div>
  </div></section>;
}

const fallback: NonNullable<Marketing["sections"]> = [{ type: "HOW_IT_WORKS" }, { type: "BENEFITS" }];
export function CreatorMarketing({ children, sections, session }: { children: ReactNode; sections?: Marketing; session: PrivatePanelSession }) {
  return <div className="creatorMarketing">
    <div className="creatorLanding">
      <img alt={t("Af4klP")} src={image("2fb67de5cada50399335a03ac11b8e83271559ab2335135f2727d6a40c51e4a6")} />
      <div className="creatorConsent"><h2>{t("PqYfh/")}</h2><p>{t("41wkMc")}</p>{children}</div>
    </div>
    {(Array.isArray(sections?.sections) ? sections.sections : fallback).map(({ type, creators }) => {
      if (type === "HOW_IT_WORKS") return <HowItWorks key={type} />;
      if (type === "BENEFITS") return <Benefits key={type} />;
      if (type === "OTHER_CREATORS" && creators?.length) return <Featured key={type} quotes={creators} session={session} />;
      return null;
    })}
  </div>;
}
