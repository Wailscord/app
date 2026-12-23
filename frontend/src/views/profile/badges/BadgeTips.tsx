import type { RefObject } from "react";
import { Button, DiscoveryCoachmark } from "@/components/common";
import { RiveArtwork } from "@/components/common/RiveArtwork";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { isMock } from "@/platform/native";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useCurrentUser } from "@/stores/user";
import { openContentLink } from "@/markdown/links";
import { openBadgeDirectory } from "./AccountBadges";
import { useUserBadges } from "./catalog";
import { badgeId } from "./directory";

const art = "https://cdn.discordapp.com/assets/content/478c4e2368b95b01e5322800305a95640e4044e34f0da08b51845bc91b51526e.riv";
const help = "https://support.discord.com/hc/articles/44393096706583";
const { BADGE_CUSTOMIZATION_WEB_COACHMARK: customize, NITRO_BADGE_UNHIDDEN_NOTICE: unhidden } = DiscoveryContent;
const dismiss = (content: typeof customize | typeof unhidden) => void dismissDiscoveryContent(content).catch(() => { });

export function BadgeTips({ target }: { target: RefObject<HTMLElement | null> }) {
  const me = useCurrentUser(), reduced = useReducedMotion();
  const badges = useUserBadges(me?.id)?.badges;
  const returned = !!badges?.find((badge) => badge.badge_id === badgeId.nitro)?.auto_unhidden;
  const showReturned = useDiscoveryContent(unhidden, returned);
  const showCustomize = useDiscoveryContent(customize, !returned && !!badges?.some((badge) => badge.owned));
  if (showReturned) return <DiscoveryCoachmark shown target={target} position="right" title={t("ZRLAIy")} body={t("sEGQaJ")} onClose={() => dismiss(unhidden)}
    actions={<Button fullWidth onClick={() => { dismiss(unhidden); void openContentLink(help); }}>{t("hvVgAZ")}</Button>} />;
  return <DiscoveryCoachmark shown={showCustomize} target={target} position="right" gradient="blue" title={t("9JoKQb")} body={t(me?.premium_type === 2 ? "p82vky" : "IDh31t")} onClose={() => dismiss(customize)}
    graphic={!isMock && <RiveArtwork src={art} artboard="Badges Coachmark" stateMachine="State Machine 1" decorative reducedMotion={reduced} dataBinding={{ on: true, reducedMotion: reduced }} />}
    actions={<Button fullWidth onClick={() => { dismiss(customize); openBadgeDirectory(); }}>{t("4P5I8V")}</Button>} />;
}
