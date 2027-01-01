import { Tooltip } from "@/components/common";
import { CheckmarkSmallBoldIcon, PlusSmallIcon } from "@/icons";
import { t } from "@/i18n";
import type { ShopProduct } from "@/stores/actions/shop";
import { navigateSwatches } from "@/views/settings/ThemeGallery";

interface VariantsProps {
  product: ShopProduct;
  variants: ShopProduct[];
  selected: number;
  owned?: Set<string>;
  open?: boolean;
  max?: number;
  onSelect(index: number): void;
  onPreview(index?: number): void;
  onMore?: () => void;
}

function dark(color: string) {
  const channels = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)?.slice(1).map((part) => parseInt(part, 16));
  return channels != null && channels[0] * .299 + channels[1] * .587 + channels[2] * .114 < 77;
}

export function ShopVariants({ product, variants, selected, owned, open, max = Infinity, onSelect, onPreview, onMore }: VariantsProps) {
  const overflow = variants.length > max;
  const shown = overflow ? variants.slice(0, max - 1) : variants;
  const hidden = selected >= shown.length;
  return <div className="shopSwatches" role="radiogroup" aria-label={product.name} data-open={open || undefined} onKeyDown={navigateSwatches}>
    {shown.map((variant, index) => {
      const acquired = owned?.has(variant.sku_id), label = variant.variant_label || variant.name, color = variant.variant_value ?? "";
      const swatch = <button key={variant.sku_id} type="button" role="radio" className="shopSwatch wc-focus-ring" aria-checked={index === selected}
        aria-label={acquired ? `${label}, ${t("6cfuDj")}` : label} tabIndex={index === (hidden ? 0 : selected) ? 0 : -1}
        style={{ backgroundColor: color || "var(--background-mod-strong)", zIndex: variants.length - Math.abs(selected - index) }}
        onClick={() => onSelect(index)} onMouseEnter={() => onPreview(index)} onMouseLeave={() => onPreview()}>
        {acquired && <CheckmarkSmallBoldIcon size="xxs" color={dark(color) ? "white" : "black"} />}
      </button>;
      return acquired ? <Tooltip key={variant.sku_id} text={t("6cfuDj")} labelChild={false}>{swatch}</Tooltip> : swatch;
    })}
    {overflow && <button type="button" className="shopSwatch shopSwatchMore wc-focus-ring" aria-label={t("+0zcgs")} data-selected={hidden || undefined}
      style={{ zIndex: hidden ? variants.length + 1 : 0 }} onClick={onMore}><PlusSmallIcon size="xxs" /></button>}
  </div>;
}
