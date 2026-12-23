import { storeAssetURL } from "@/utils/cdn";
import type { Storefront, StoreListing } from "./data";

export function productMedia(storefront: Storefront, listing: StoreListing) {
  const { application_id: app } = storefront;
  const slides = [];
  if (app === listing.sku.application_id) {
    for (const item of listing.sku.tenant_metadata?.social_layer?.carousel_items ?? []) {
      const id = item.asset_id;
      if (!id) continue;
      const asset = listing.assets?.find((row) => row.id === id) ?? storefront.assets.find((row) => row.id === id);
      if (!asset) continue;
      const video = asset.mime_type.startsWith("video/");
      if (!video && !asset.mime_type.startsWith("image/")) continue;
      const image = storeAssetURL(app, id, 747);
      if (!image) continue;
      slides.push({
        item, image, video: video ? storeAssetURL(app, id, 747, "mp4") : undefined,
        thumbnail: storeAssetURL(app, item.thumbnail_asset_id, 112) ?? image,
        background: storeAssetURL(app, item.background_asset_id, 747),
        icon: storeAssetURL(app, item.label_icon_asset_id),
      });
    }
  }
  return slides;
}
