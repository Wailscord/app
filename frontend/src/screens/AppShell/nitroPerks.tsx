import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { useExperimentBucket } from "@/stores/experiments";
import type { PerkCardComponent } from "@/stores/marketing";
import type { MarketingAsset, MarketingButton } from "@/discord/marketingProto";
import { snowflake } from "@/utils/snowflake";
import { openGiftSelection } from "@/views/billing/gifting/openGiftSelection";
import { nitroRewardCopy, openClassicPurchase, openNitroPurchase, useNitroOrbs } from "@/views/nitroOrbs";
import { openBadgeDirectory } from "@/views/profile/badges/AccountBadges";
import { badgeId } from "@/views/profile/badges/directory";
import { openSettings } from "@/views/settings/store";
import { previewTheme } from "@/views/settings/themeEditor";
import type { NitroPerk } from "./NitroPerkCard";
import type { Tenure } from "./nitroTenure";

const content = "https://cdn.discordapp.com/assets/content/";
const themesArt = `${content}c0c412ad58e2520901e2cb967308eb432d0b349b3b5f54b14f141e12b80f7d42.svg`;
const iconsArt = `${content}7bb191dd09571f8910a367c7cf35b500ea7b64dde29309c7c74831cc16b1dc1d.png`;
const uploadsArt = `${content}804d87fc1c1330e6413159eaacc359de89bdfbec7b4602532b1bd074868783c8.svg`;
const themeCount = 20;

export const perkTabs = [["bestof", "q1u7nQ"], ["appearance", "CUnZkZ"], ["upgrades", "KC5q8v"], ["vip", "DjEAcv"]] as const;
export type PerkTab = typeof perkTabs[number][0];
export type FavoritePerk = NitroPerk & { tabs: readonly PerkTab[] };

const openProfile = () => openSettings("profiles");
const nameStyles = (): NitroPerk => ({ id: "displayNameStyles", title: t("OLtTrt"), description: t("di/pXR"), cta: t("jVcuVY"), action: openProfile,
  art: `${content}cd580e29aa6ad4aa731dba64c23331d6bc556ad2e236ec1b5781206f6e71cb50.svg` });
const themes = (action: () => void): NitroPerk => ({ id: "clientThemes", title: t("acc6h6"), description: t("WQazjs", { themeCount }),
  cta: t("jVcuVY"), action, art: themesArt });
const questRewards = (action?: () => void): NitroPerk => ({ id: "permadecos", title: t("L14NZN"), description: t("eCZkAI"), cta: action && t("jVcuVY"), action,
  art: `${content}ef081d5f86c6c1d63f7f026517c0226c59bba2618b3d65a7ce91dc10019b35ad.svg` });
const appIcons = (cta: "y9TxXV" | "jVcuVY"): NitroPerk => ({ id: "customAppIcons", title: t("GU+wqh"), description: t("1uPk1Z"), cta: t(cta),
  action: () => openSettings("in-app-icon"), art: iconsArt });

function tenurePerk(tenure: Tenure | undefined, credits: boolean, reduced: boolean): NitroPerk {
  const muted = tenure && tenure.status !== "earned" || credits;
  const still = reduced && !muted;
  return {
    id: "tenureBadge", title: tenure?.title ?? (credits ? t("tx9Fvw") : ""), pill: t("jyYgZ+"),
    art: still ? tenure?.icon : tenure?.art ?? (credits ? "/assets/242f4d0069d97414.svg" : undefined),
    artClass: `np-artTenure${muted ? " np-artDimmed" : ""}${still ? " np-artStatic" : ""}`,
    caption: tenure && t("Hu4jfi", { date: tenure.since }), description: tenure?.description ?? (credits ? t("erUSmA", { months: 1 }) : undefined),
    subscriptionRequired: true, progress: tenure?.progress, cta: t("jVcuVY"), action: () => openBadgeDirectory(badgeId.nitro),
  };
}

function useOrbPerks() {
  const { showReward, showMarketing, rewards, deprecated } = useNitroOrbs();
  const out: NitroPerk[] = [];
  if (showReward) {
    const { summary, ...copy } = nitroRewardCopy(rewards, deprecated);
    out.push({ ...copy, footer: summary || undefined, id: "nitroOrbsRewards", art: "/assets/8f530451dce1ccc0.svg", artClass: "np-artLarge",
      cta: t("BxjHiu"), action: () => navigate("/shop?tab=orbs") });
  }
  if (showMarketing) out.push({ id: "orbMultiplier", title: t("Csf5Ol"), description: t("NpUfej", { bonusOrbMultiplier: 1.2 }), cta: t("jVcuVY"),
    art: `${content}6a45cf480a4894d29a155fbc23df4dca701a69e7f09227ef964a61bdb6e5833a.png`, artClass: "np-artMultiplier",
    action: () => navigate("/quest-home") });
  return out;
}

export function useWhatsNewPerks(tenure: Tenure | undefined, credits: boolean, reduced: boolean): NitroPerk[] {
  const orbs = useOrbPerks();
  const largeUploads = useExperimentBucket("2026-09-nitro-file-upload-rollout") === 1;
  const cards = [tenurePerk(tenure, credits, reduced), ...orbs, nameStyles(), themes(() => previewTheme()), questRewards(openProfile), appIcons("y9TxXV")];
  if (largeUploads) cards.splice(2, 0, { id: "nitroFileUpload1gb", title: t("/cV3ka"), description: t("H523FI"), art: uploadsArt });
  return cards.slice(0, 6);
}

function favorites(tenure: Tenure | undefined, light: boolean, largeUploads: boolean): FavoritePerk[] {
  const boosts = { boostCount: 2, percentageOff: 30 };
  const cta = t("jVcuVY");
  const art = (name: string) => content + name;
  return [
    { id: "serverBoosts", title: t("pWySes", boosts), description: t("cWFUoT", boosts), subscriptionRequired: true, cta, action: () => openSettings("server-boost"),
      art: art("a9ce5551f37c49862694d063777be6e02b9190ff9a205c7c62f5fe9cecb673de.svg"), tabs: ["bestof", "upgrades"] },
    { id: "profiles", title: t("xDRab3"), description: t("yn6fWA"), cta, action: openProfile,
      art: art("a89ff8a07704142beff857453a6c8aa15400cf711f8fe3cbbfa7ff4f0b2a334f.svg"), tabs: ["bestof", "appearance"] },
    { id: "hdVideo", title: t("/mQ5gg"), description: t("7WwAXh"),
      art: art("2af3a2846a762c266ce197f82418f1f084b3b7aa12a3f38d4865682a2f715072.svg"), tabs: ["bestof", "upgrades"] },
    { ...themes(() => openSettings("theme")), tabs: ["bestof", "appearance"] },
    { id: "moreEmojis", title: t("D8vIDT"), description: t("DRMecB"),
      art: art("96dd57d4bf82369b228168d944da9a2d72bdf1f73640cd50802379ffcf925354.svg"), tabs: ["bestof", "upgrades"] },
    { id: "largeUploads", title: t("nL1WZV"), description: largeUploads ? t("teOTfv", { maxFileSize: "1GB" }) : t("k8LC1w", { maxSizeMb: 500 }),
      art: uploadsArt, tabs: ["bestof", "upgrades"] },
    { ...appIcons("jVcuVY"), tabs: ["appearance"] },
    { id: "entranceSounds", title: t("WJfCPi"), description: t("liQKJR"), cta, action: () => openSettings("soundboard"),
      art: art("61471321446262d980f72210a31bbce561d7021e51f4ea2988d63e413df9fe04.svg"), tabs: ["appearance"] },
    { ...nameStyles(), tabs: ["appearance"] },
    { id: "customSounds", title: t("Cu/oFd"), description: t("czj2aa"),
      art: art("2d617cf5c40353ca4ec6ac76e1a48f6781439c18db06b8cfab0f194358abe555.svg"), tabs: ["upgrades"] },
    { id: "specialStickers", title: t("MQoVeb"), description: t("HGCLZX"), artClass: "np-artSticker",
      art: art("c561ce5c9866c0bdb3f8c9dc43164f873414c3d905d1ab4beace8020dc4933fc.svg"), tabs: ["upgrades"] },
    { id: "superReactions", title: t("qERvAA"), description: t("WkUWzx"),
      art: art("8a9a80f2b924da025612a160c7dc74c5e0fe675a90e3424737e6c5927739a6d0.svg"), tabs: ["upgrades"] },
    { id: "videoBackgrounds", title: t("ssVDYQ"), description: t("aUSRMa"),
      art: light ? "/assets/983b60e4fcaf973b.svg" : "/assets/1eb1b74667b4c0f0.svg", tabs: ["upgrades"] },
    { id: "earlyAccess", title: t("g/KRY6"), description: t("JzAmJc"),
      art: art("3ba8fce33a4733cdbadc10ac378d1b5523b0c0961e7edc74372c159e3009727f.svg"), tabs: ["vip"] },
    { id: "badge", title: t("Bn3CtB"), description: t("LmENwu"), subscriptionRequired: true, art: tenure?.icon, artClass: "np-artBadge", tabs: ["vip"] },
    { id: "memberPricing", title: t("MTD+7w"), description: t("Bhs0s6"), cta: t("dBJVnZ"), action: () => navigate("/shop"),
      art: art("1314d17fb23c01337cac4bfdaaff48c5e6ac1f515b0647f0964922b988f095c1.svg"), tabs: ["vip"] },
  ];
}

export function useFavoritePerks(tenure: Tenure | undefined, light: boolean, shown: readonly NitroPerk[]): FavoritePerk[] {
  const largeUploads = useExperimentBucket("2026-09-nitro-file-upload-rollout") === 1;
  const orbs = useOrbPerks();
  const all: FavoritePerk[] = [...favorites(tenure, light, largeUploads), ...orbs.map((perk) => ({ ...perk, tabs: ["vip"] as const })),
    { ...questRewards(), tabs: ["vip"] }];
  return all.filter((perk) => !shown.some(({ id }) => id === perk.id));
}

export function marketingAction(button: MarketingButton): (() => void) | undefined {
  const { storefrontApplicationId, shopCollectionId, deeplinkSection } = button;
  switch (button.buttonAction) {
    case undefined: case 0: return;
    case 1: return () => navigate(deeplinkSection ? `/store?section=${encodeURIComponent(deeplinkSection)}` : "/store");
    case 3: return openClassicPurchase;
    case 7: return snowflake(storefrontApplicationId) ? () => navigate(`/shop?tab=game-shops&applicationId=${storefrontApplicationId}`) : undefined;
    case 8: return;
    case 9: return () => navigate(snowflake(shopCollectionId) ? `/shop/collection/${shopCollectionId}` : "/shop");
    case 10: return openGiftSelection;
    case 11: return () => openBadgeDirectory();
    case 12: return openProfile;
    case 13: return;
    default: return openNitroPurchase;
  }
}

export function themedAsset(asset: MarketingAsset | undefined, dark: boolean, reduced: boolean) {
  return (dark ? reduced ? asset?.darkStaticUrl : asset?.darkUrl : reduced ? asset?.lightStaticUrl : asset?.lightUrl) || undefined;
}

export function marketingPerk({ id, surface }: PerkCardComponent, light: boolean, reduced: boolean): NitroPerk {
  const background = themedAsset(surface.background, !light, reduced);
  const dark = !light || !!background;
  const logo = themedAsset(surface.thirdPartyLogo, dark, reduced);
  const action = surface.button && marketingAction(surface.button), cta = surface.button?.copy?.trim();
  return {
    id: `nitro-perk-card-${id}`, title: surface.header?.trim() ?? "", description: surface.description?.trim() || undefined, background,
    art: themedAsset(surface.foreground, dark, reduced), caption: logo && <img alt="" src={proxied(logo)} />, ...(action && cta && { cta, action }),
  };
}
