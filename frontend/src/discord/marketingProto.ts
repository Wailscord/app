import type { ProtoField } from "./protoSchema";

const field = (no: number, name: string, type = "string"): ProtoField => ({ no, name, type });

export const marketingMessages: Record<string, ProtoField[]> = {
  MarketingProperties: [field(11, "giftBanner", "GiftCustomizationBanner"), field(27, "shopTabTooltip", "ShopTabTooltip"), field(32, "shopCoachmark", "ShopCoachmark"),
    field(33, "nitroPerkCard", "MarketingPerkCard"), field(34, "shopCollectionBlock", "ShopCollectionBlock"),
    field(38, "nitroHomeSectionHeader", "MarketingSectionHeader"),
    field(40, "shopGiftIcon", "MarketingGiftIcon")],
  GiftCustomizationBanner: [field(6, "asset", "MarketingAsset")],
  ShopCollectionBlock: [field(2, "title"), field(3, "art", "MarketingAsset"), field(4, "button", "MarketingButton")],
  ShopTabTooltip: [field(1, "header"), field(2, "body"), field(3, "asset", "MarketingAsset"), field(6, "badgeText"), field(9, "badgeCountdownEndsAt")],
  ShopCoachmark: [field(1, "asset", "MarketingAsset"), field(8, "badgeCountdownEndsAt"), field(11, "header"), field(12, "body"), field(13, "buttonLabel"), field(14, "badgeText")],
  MarketingGiftIcon: [field(1, "trinketAnimation")],
  MarketingPerkCard: [
    field(2, "header"), field(4, "description"), field(5, "button", "MarketingButton"), field(6, "background", "MarketingAsset"),
    field(7, "foreground", "MarketingAsset"), field(8, "thirdPartyLogo", "MarketingAsset"),
    { ...field(9, "placements", "int32"), repeated: true, packed: true }, field(10, "position", "uint32"), field(11, "nitroHomeSection", "int32"),
  ],
  MarketingSectionHeader: [field(2, "header"), field(4, "subheader"), field(5, "helpArticle", "MarketingArticle")],
  MarketingButton: [
    field(1, "copy"), field(2, "buttonAction", "int32"), field(3, "deeplinkSection"),
    field(5, "storefrontApplicationId", "google.protobuf.StringValue"), field(6, "shopCollectionId", "google.protobuf.StringValue"),
  ],
  MarketingAsset: [field(1, "lightUrl"), field(2, "darkUrl"), field(3, "lightStaticUrl"), field(4, "darkStaticUrl")],
  MarketingArticle: [field(1, "id"), field(2, "linkText")],
};

export interface MarketingButton {
  copy?: string;
  buttonAction?: number;
  deeplinkSection?: string;
  storefrontApplicationId?: string;
  shopCollectionId?: string;
}
export interface MarketingAsset { lightUrl?: string; darkUrl?: string; lightStaticUrl?: string; darkStaticUrl?: string }
export interface MarketingPerkCard {
  header?: string;
  description?: string;
  button?: MarketingButton;
  background?: MarketingAsset;
  foreground?: MarketingAsset;
  thirdPartyLogo?: MarketingAsset;
  placements?: number[];
  position?: number;
  nitroHomeSection?: number;
}
export interface MarketingSectionHeader { header?: string; subheader?: string; helpArticle?: { id?: string; linkText?: string } }
export interface MarketingGiftIcon { trinketAnimation?: string }
export interface ShopTabCopy { header?: string; body?: string; asset?: MarketingAsset; buttonLabel?: string; badgeText?: string; badgeCountdownEndsAt?: string }
export interface ShopCollectionBlock { title?: string; art?: MarketingAsset; button?: MarketingButton }
export interface GiftCustomizationBanner { asset?: MarketingAsset }
export interface MarketingProperties {
  giftBanner?: GiftCustomizationBanner;
  shopCollectionBlock?: ShopCollectionBlock;
  shopTabTooltip?: ShopTabCopy; shopCoachmark?: ShopTabCopy;
  shopGiftIcon?: MarketingGiftIcon; nitroPerkCard?: MarketingPerkCard; nitroHomeSectionHeader?: MarketingSectionHeader;
}
