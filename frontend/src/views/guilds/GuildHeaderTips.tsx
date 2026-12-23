import type { RefObject } from "react";
import { Button, DiscoveryCoachmark } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { proxied } from "@/platform/native";
import { useCan, useUserStore } from "@/stores";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { getCurrentUserId } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { assetURL } from "@/utils/cdn";
import { openGuildSettings } from "./settings";

interface Tip { content: Parameters<typeof dismissDiscoveryContent>[0]; title: MessageKey; body: MessageKey; label: MessageKey; section: string; art: string; video?: boolean }

const roleSubscriptions: Tip = { content: DiscoveryContent.GUILD_HEADER_ROLE_SUBSCRIPTION_UPSELL, title: "C0m4rQ", body: "zOHfEX", label: "OgQQbG",
  section: "subscriptions", art: assetURL("c4cc60770e7dcef2.svg") };
const webPage: Tip = { content: DiscoveryContent.GUILD_DISCOVERY_LANDING_PAGE_SETTINGS_UPSELL, title: "Hgd22r", body: "SorTPA", label: "9l+df7",
  section: "discovery", art: assetURL("d611c6cf03ca4eff.svg") };
const tierTemplates: Tip = { content: DiscoveryContent.SERVER_SUBSCRIPTION_TIER_TEMPLATE_UPSELL, title: "gCgirr", body: "fLMZFw", label: "BQq86h",
  section: "subscriptions-template", art: "https://cdn.discordapp.com/assets/server-subscription-tier-template/upsell.mov", video: true };
const monetizable = ["CREATOR_MONETIZABLE", "CREATOR_MONETIZABLE_PROVISIONAL", "CREATOR_MONETIZABLE_DISABLED"];

function useHeaderTip(guild: Guild, enabled: boolean): Tip | undefined {
  const manager = useCan(Permissions.MANAGE_GUILD, guild), administrator = useCan(Permissions.ADMINISTRATOR, guild);
  const eligible = useUserStore((state) => state.countryCode) === "US";
  const has = (feature: string) => guild.features.includes(feature);
  const offer = enabled && guild.owner_id === getCurrentUserId() && has("COMMUNITY") && eligible && !monetizable.some(has);
  const page = enabled && manager && has("DISCOVERABLE");
  const templates = enabled && administrator && has("ROLE_SUBSCRIPTIONS_ENABLED") && !has("ROLE_SUBSCRIPTIONS_AVAILABLE_FOR_PURCHASE");
  const showOffer = useDiscoveryContent(roleSubscriptions.content, offer);
  const showPage = useDiscoveryContent(webPage.content, page && !showOffer);
  const showTemplates = useDiscoveryContent(tierTemplates.content, templates && !showOffer && !showPage);
  return showOffer ? roleSubscriptions : showPage ? webPage : showTemplates ? tierTemplates : undefined;
}

export function GuildHeaderTips({ guild, target, enabled }: { guild: Guild; target: RefObject<HTMLElement | null>; enabled: boolean }) {
  const tip = useHeaderTip(guild, enabled);
  if (!tip) return null;
  const dismiss = () => void dismissDiscoveryContent(tip.content).catch(() => { });
  const src = proxied(tip.art);
  return <DiscoveryCoachmark shown target={target} position="bottom" title={t(tip.title)} body={t(tip.body)} onClose={dismiss}
    graphic={tip.video ? <video src={src} autoPlay loop muted playsInline /> : <img src={src} alt="" />}
    actions={<Button fullWidth onClick={() => { dismiss(); openGuildSettings(guild.id, tip.section); }}>{t(tip.label)}</Button>} />;
}
