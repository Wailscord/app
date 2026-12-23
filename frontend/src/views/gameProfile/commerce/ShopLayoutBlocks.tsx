import { Children, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { Button, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t, type MessageKey } from "@/i18n";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { ShelfList } from "@/views/discoverGames/shared";

export type Json = Record<string, unknown>;
export const record = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
export const number = (value: unknown, fallback: number) => typeof value === "number" && Number.isFinite(value) ? value : fallback;
export const text = (value: unknown) => typeof value === "string" ? value : undefined;

const names: Record<string, MessageKey> = {
  COLLECTIBLES_SHOP_THE_VAULT_COLLECTION: "/35Yzx",
  COLLECTIBLES_SHOP_THE_COLLECTION: "xYKa1T",
  COLLECTIBLES_SHOP_FEED_END_OF_SCROLL_TEXT: "Yr70c4",
  COLLECTIBLES_SHOP_FEED_END_OF_SCROLL_BUTTON: "AfrvRD",
  COLLECTIBLES_SHOP_FEED_END_OF_SCROLL_BUTTON_BROWSE: "i/yzHs",
  COLLECTIBLES_FIND_YOUR_STYLE_SECTION_HEADER: "NSv5KV",
  COLLECTIBLES_FIND_YOUR_STYLE_SECTION_DISCLAIMER_SHORT: "euks4U",
  TAKE_ME_THERE: "jVcuVY",
  GLOBAL_DISCOVERY_QUESTS_HOME_ORBS_INTRO_TITLE: "BCBIlp",
  GLOBAL_DISCOVERY_QUESTS_HOME_ORBS_INTRO_DESCRIPTION: "U9FY0J",
  GO_TO_QUEST_HOME_CTA: "1CdL8d",
};

export function layoutText(value: unknown) {
  const content = value == null ? "" : String(value);
  const key = Object.hasOwn(names, content) ? names[content] : undefined;
  return key ? t(key) : content;
}

interface Asset { src: string; alt: string }

export function readAssets(value: unknown, theme: "light" | "dark"): Asset[] {
  if (Array.isArray(value)) return value.flatMap((entry) => readAssets(entry, theme));
  if (typeof value === "string") return value ? [{ src: value, alt: "" }] : [];
  if (!record(value)) return [];
  if ("src" in value) return readAssets(value.src, theme).map(({ src }) => ({ src, alt: text(value.alt) ?? "" }));
  const src = text(value[theme]);
  return src ? [{ src, alt: "" }] : [];
}

const isVideo = (src: string) => /\.(mp4|webm|mov)$/i.test(src.split(/[?#]/, 1)[0] ?? "");

function useAssets(value: unknown) {
  const theme = useSyncExternalStore(subscribeAppearance, getEffectiveTheme) === "light" ? "light" : "dark";
  return readAssets(value, theme);
}

export function LayoutImage({ src }: { src: unknown }) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const reduced = useReducedMotion();
  const assets = useAssets(src);
  const asset = assets.find((entry) => !failed.includes(entry.src));
  if (!asset) return null;
  const onError = () => setFailed((value) => [...value, asset.src]);
  return isVideo(asset.src)
    ? <video key={asset.src} className="shopLayout-image" src={proxied(asset.src)} autoPlay={!reduced} loop muted playsInline onError={onError} />
    : <img className="shopLayout-image" src={proxied(asset.src)} alt={asset.alt} onError={onError} />;
}

export function LayoutButton({ props, variant }: { props: Json; variant?: "overlay-primary" }) {
  const href = text(props.href);
  const requested = props.variant === "primary" ? "brand" : props.variant === "overlay-primary" || props.variant === "overlay-secondary" ? props.variant : "secondary";
  return <Button variant={variant ?? requested} onClick={(event) => {
    event.stopPropagation();
    if (href) navigate(href);
  }}>{layoutText(props.ctaText)}</Button>;
}

function Background({ props, children }: { props: Json; children: ReactNode }) {
  const asset = useAssets(props.backgroundImage)[0];
  const reduced = useReducedMotion();
  const video = asset && isVideo(asset.src);
  return <div className="shopLayout-background" style={{
    backgroundImage: asset && !video ? `url(${JSON.stringify(proxied(asset.src))})` : undefined,
    backgroundSize: text(props.backgroundSize) ?? "cover", backgroundPosition: text(props.backgroundPosition) ?? "center",
    backgroundRepeat: text(props.backgroundRepeat) ?? "no-repeat", backgroundColor: text(props.backgroundColor),
    padding: text(props.padding) ?? number(props.padding, 16),
  }}>
    {video && <video className="shopLayout-backgroundVideo" src={proxied(asset.src)} autoPlay={!reduced} loop muted playsInline />}
    {children}
  </div>;
}

function gradient(props: Json) {
  const colors = Array.isArray(props.colors) ? props.colors.filter((color): color is string => typeof color === "string") : [];
  const first = colors[0];
  if (!first) return;
  return `linear-gradient(${number(props.angle, 180)}deg, ${(colors.length > 1 ? colors : [first, first]).join(", ")})`;
}

function Carousel({ props, children }: { props: Json; children: ReactNode }) {
  const [selected, setSelected] = useState(0);
  const [hovered, setHovered] = useState(false);
  const slides = Children.toArray(children);
  const count = slides.length;
  const current = selected < count ? selected : 0;
  const paused = props.paused === true || hovered || count < 2;
  const duration = number(props.slideDuration, 5000);
  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => setSelected((index) => index + 1 >= count ? 0 : index + 1), duration);
    return () => window.clearInterval(timer);
  }, [paused, duration, count]);
  function position(index: number) {
    if (index === current) return "center";
    if (current === count - 1 && index === 0) return "right";
    if (current === 0 && index === count - 1) return "left";
    return index < current ? "left" : "right";
  }
  return <div className="shopLayout-carousel" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setHovered(true)} onBlur={() => setHovered(false)}>
    {slides.map((slide, index) => <div key={index} className="shopLayout-slide" data-position={position(index)} inert={index !== current}>{slide}</div>)}
  </div>;
}

function LinkCard({ href, className, children }: { href?: string; className: string; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  if (!href) return <div className={className}>{children}</div>;
  return <div ref={card} className={`${className} shopLayout-link wc-focus-ring`} role="link" tabIndex={0} onClick={() => navigate(href)}
    onKeyDown={(event) => { if (event.key === "Enter" && event.target === card.current) navigate(href); }}>{children}</div>;
}

function FeaturedCollection({ props }: { props: Json }) {
  const href = text(props.href);
  const body = <div className="shopLayout-collectionBody">
    {props.logoSrc != null && <div className="shopLayout-collectionLogo"><LayoutImage src={props.logoSrc} /></div>}
    {props.ctaText != null && <LayoutButton props={{ href, ctaText: props.ctaText }} variant="overlay-primary" />}
  </div>;
  return <LinkCard href={href} className="shopLayout-collection">
    <div className="shopLayout-card is-overflowable">
      {props.backgroundImage != null
        ? <Background props={{ backgroundImage: props.backgroundImage, backgroundPosition: "left", padding: 24 }}>{body}</Background>
        : <div className="shopLayout-background" style={{ padding: 24 }}>{body}</div>}
    </div>
    {props.supplementalImage != null && <div className="shopLayout-supplemental"><LayoutImage src={props.supplementalImage} /></div>}
  </LinkCard>;
}

function HeroHeader({ props }: { props: Json }) {
  return <div className="shopLayout-heroHeader">
    {props.logoSrc != null && <div className="shopLayout-heroLogo"><LayoutImage src={props.logoSrc} /></div>}
    {props.href != null && <LayoutButton props={{ href: props.href, ctaText: "COLLECTIBLES_SHOP_THE_COLLECTION" }} variant="overlay-primary" />}
  </div>;
}

function ContainedHero({ props, children }: { props: Json; children: ReactNode }) {
  return <div className="shopLayout-hero">
    <Background props={{ backgroundImage: props.bannerSrc, backgroundColor: props.backgroundColor, backgroundPosition: "left center", padding: "var(--space-8)" }}>
      <div className="shopLayout-heroContent"><HeroHeader props={props} />{children}</div>
    </Background>
  </div>;
}

function FullHero({ props, children }: { props: Json; children: ReactNode }) {
  return <div className="shopLayout-fullHero">
    <div className="shopLayout-heroBanner" style={{ background: text(props.backgroundColor) }}><LayoutImage src={props.bannerSrc} /></div>
    <div className="shopLayout-fullHeroContent"><HeroHeader props={props} />{children}</div>
  </div>;
}

export function DecorativeBlock({ block, props, children }: { block: string; props: Json; children: ReactNode[] }) {
  switch (block) {
    case "Card": return <div className={props.overflowable === true ? "shopLayout-card is-overflowable" : "shopLayout-card"}>{children}</div>;
    case "BackgroundImage": return <Background props={props}>{children}</Background>;
    case "GradientBackground": return <div className="shopLayout-background" style={{ backgroundImage: gradient(props), padding: number(props.padding, 16) }}>{children}</div>;
    case "InteractiveHScroll": return <div className="shopLayout-scroll" style={{ "--shelf-gap": `var(--space-${number(props.gap, 24)})` } as CSSProperties}>
      <ShelfList title={text(props.ariaLabel) ?? text(props["aria-label"])}>{children}</ShelfList></div>;
    case "Carousel": return <Carousel props={props}>{children}</Carousel>;
    case "Skeleton": return <div className="shopLayout-skeleton" aria-hidden>{children.map((child, index) => <div key={index} className="shopLayout-shimmer"><div inert>{child}</div></div>)}</div>;
    case "FeaturedChip": return <div className="shopLayout-card"><LinkCard href={text(props.href)} className="shopLayout-chip">
      <Background props={{ backgroundImage: props.backgroundImage, backgroundPosition: "left" }}>
        <div className="shopLayout-chipText"><Text variant="body-lg/semibold" color="text-overlay-light">{layoutText(props.ctaText)}</Text></div>
      </Background></LinkCard></div>;
    case "FeaturedCollection": return <FeaturedCollection props={props} />;
    case "ContainedHero": return <ContainedHero props={props}>{children}</ContainedHero>;
    case "FullHero": return <FullHero props={props}>{children}</FullHero>;
    default: return null;
  }
}
