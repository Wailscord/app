import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { Heading, Modal, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { ArrowAngleRightUpIcon, TicketIcon, VoiceNormalIcon, VoiceXIcon } from "@/icons";
import { getApplication, useApplications } from "@/stores/applications";
import { storeAssetURL } from "@/utils/cdn";
import { rgbHex } from "@/utils/profileColors";
import { playback } from "@/views/chat/accessories/playback";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import { WishlistButton } from "@/views/profile/WishlistButton";
import { ShareEmbed } from "@/views/sdkTools/EmbedBuilder";
import { productShare, type EmbedShare } from "@/views/sdkTools/embedSelection";
import { getEffectiveTheme } from "@/views/settings/prefs";
import type { Storefront, StoreListing } from "./data";
import { productMedia } from "./productMedia";

interface Props {
  storefront: Storefront;
  listing: StoreListing;
  onClose(): void;
  children: ReactNode;
  bundle: ReactNode;
}

type Slides = ReturnType<typeof productMedia>;

function BundleGrid({ slides, index, select }: { slides: Slides; index: number; select(index: number): void }) {
  function move(event: KeyboardEvent<HTMLButtonElement>, current: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let target: number;
    switch (event.key) {
      case "ArrowLeft": target = (current + slides.length - 1) % slides.length; break;
      case "ArrowRight": target = (current + 1) % slides.length; break;
      case "Home": target = 0; break;
      case "End": target = slides.length - 1; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    select(target);
    const button = event.currentTarget.parentElement?.children[target];
    if (button instanceof HTMLButtonElement) button.focus();
  }
  return <div className="gameBundle">
    <Text variant="body-xs/semibold" color="text-subtle">{t("U7DAV9")}</Text>
    <div className="gameBundleGrid" role="group" aria-label={t("U7DAV9")}>
      {slides.map(({ thumbnail, item }, i) => <button key={i} type="button" className="wc-focus-ring" aria-pressed={i === index}
        aria-label={item.label || item.title || t("2SXOrM", { pageNumber: i + 1 })} onClick={() => select(i)} onKeyDown={(event) => move(event, i)}>
        <img src={thumbnail} alt="" draggable={false} />
      </button>)}
    </div>
  </div>;
}

function attachVideo(element: HTMLVideoElement | null) {
  if (!element) return;
  element.defaultMuted = element.muted;
  return () => { element.pause(); playback(element, false); };
}

function ProductHero({ slide, listing, muted, setMuted }: {
  slide?: Slides[number]; listing: StoreListing; muted: boolean; setMuted(value: boolean): void;
}) {
  const { sku } = listing;
  const social = sku.tenant_metadata?.social_layer;
  const image = slide?.image ?? storeAssetURL(sku.application_id, social?.card_image_asset_id ?? sku.thumbnail_asset_id, 747);
  const backdrop = slide ? slide.background : storeAssetURL(sku.application_id, social?.card_background_image_asset_id, 747);
  const [color] = useAvatarPalette(backdrop ? undefined : image);
  const reduced = useReducedMotion();
  const alt = slide?.item.label || sku.name;
  const backgroundImage = backdrop ? `url("${backdrop}")` : `radial-gradient(circle, color-mix(in srgb, ${rgbHex(color)} 40%, black), transparent)`;
  return <div className="gameProductHero" style={{ backgroundImage }}>
    {slide?.video ? <video key={slide.video} ref={attachVideo} src={slide.video} poster={image} aria-label={alt} controls playsInline
      autoPlay={!reduced} muted={muted} onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
      onPlay={(event) => playback(event.currentTarget, true)} onPause={(event) => playback(event.currentTarget, false)} /> :
      image ? <img key={image} className={slide ? "gameSlideImage" : "gameCardImage"} src={image} alt={alt} draggable={false} /> :
        <TicketIcon size="custom" width={80} height={80} color="var(--icon-muted)" aria-hidden />}
  </div>;
}

export function ProductPresentation({ listing, storefront, bundle, children, onClose }: Props) {
  const { sku } = listing;
  const slides = useMemo(() => productMedia(storefront, listing), [storefront, listing]);
  const [selection, select] = useState(0);
  const [muted, setMuted] = useState(true);
  const [share, setShare] = useState<EmbedShare>();
  const application = useApplications(() => getApplication(sku.application_id));
  const target = useMemo(() => application && productShare(storefront, sku), [application, storefront, sku]);
  const multiple = slides.length > 1;
  const index = selection < slides.length ? selection : 0;
  const slide = slides[index];
  const { logo_asset_id: dark, light_theme_logo_asset_id: light } = storefront;
  const logo = storeAssetURL(sku.application_id, getEffectiveTheme() === "light" ? light ?? dark : dark ?? light, 256);
  const description = sku.description ?? listing.description ?? listing.summary;
  return <>
    <Modal onClose={onClose} aria-label={sku.name} size="dynamic" className="gameProductModal">
      <div className="gameProductPanels">
        <div className="gameProductActions">
          {sku.tenant_metadata?.social_layer && <WishlistButton className="gameCommerceDetailsHeart" skuId={sku.id} productName={sku.name} variant="overlay-secondary" />}
          {target?.current() && <button className="wc-focus-ring" aria-label={t("Ej3B3Y")} onClick={() => setShare(target)}><ArrowAngleRightUpIcon size="sm" /></button>}
          {slides.some((entry) => entry.video) && <button className="wc-focus-ring" aria-label={t(muted ? "YqAjXy" : "w4m945")} onClick={() => setMuted(!muted)}>
            {muted ? <VoiceXIcon size="sm" /> : <VoiceNormalIcon size="sm" />}
          </button>}
        </div>
        <div className="gameProductInfo">
          {logo && <img className="gameProductLogo" src={logo} alt={storefront.title ?? ""} />}
          <div className="gameProductCopy">
            <Heading variant={multiple ? "heading-lg/semibold" : "heading-sm/semibold"} color="text-strong">{sku.name}</Heading>
            {multiple && description && <Text variant="body-sm/normal" color="text-subtle">{description}</Text>}
            {multiple && <BundleGrid slides={slides} index={index} select={select} />}
            <div className="gameProductItem" aria-live="polite">
              {multiple && slide.item.title && <Heading variant="heading-sm/semibold" color="text-strong">{slide.item.title}</Heading>}
              {(slide?.item.label || slide?.icon) && <div className="gameProductLabel">
                {slide.icon && <img src={slide.icon} width={16} height={16} alt="" />}
                <Text variant="body-xs/medium" color="text-subtle">{slide.item.label}</Text>
              </div>}
              <Text variant="body-sm/normal" color="text-subtle">{multiple ? slide.item.description : description}</Text>
            </div>
            {bundle}
          </div>
        </div>
        <ProductHero slide={slide} listing={listing} muted={muted} setMuted={setMuted} />
      </div>
      <div className="gameProductPurchase">{children}</div>
    </Modal>
    {share?.current() && <ShareEmbed share={share} onClose={() => setShare(undefined)} />}
  </>;
}
