import type { RefObject } from "react";
import { Button, DiscoveryCoachmark } from "@/components/common";
import { RiveArtwork } from "@/components/common/RiveArtwork";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { settingError } from "@/views/settings/prefs";
import { useDiscoveryVisibility } from "@/views/discovery";

const binding = { on: true };
export function dismissGuildSpaceCoachmark(): void {
  void dismissDiscoveryContent(DiscoveryContent.GUILD_SPACE_COACHMARK).catch(settingError);
}
export function useGuildSpaceDiscovery(visible: boolean) {
  const quiet = useDiscoveryVisibility(visible);
  const coachmark = useDiscoveryContent(DiscoveryContent.GUILD_SPACE_COACHMARK, quiet);
  const highlight = useDiscoveryContent(DiscoveryContent.GUILD_SPACE_ROW_HIGHLIGHT, visible);
  return { coachmark, highlight: highlight || coachmark };
}
export function GuildSpaceCoachmark({ guild, manager, shown, target, onOpen }: { guild: Guild; manager: boolean; shown: boolean; target: RefObject<HTMLElement | null>; onOpen: () => void }) {
  const reduced = useReducedMotion();
  const published = guild.guild_space_settings?.publish_status === 1;
  const title = manager ? t(published ? "EIuDzZ" : "O2eErX") : t("PE4Cid");
  const body = manager ? t(published ? "ev0nwK" : "5W7HIh") : t("Uf5Ve7", { serverName: guild.name });
  return <DiscoveryCoachmark shown={shown} target={target} title={title} body={body} dismissOnScroll onClose={dismissGuildSpaceCoachmark}
    graphic={<RiveArtwork src="https://cdn.discordapp.com/assets/content/67d52916de05ae5374f3644778bee66c05ae690f07026521e7d55ff97dd80850.riv" artboard="Server Hub Perk" stateMachine="State Machine 1" reducedMotion={reduced} dataBinding={binding} />}
    actions={<Button variant="brand" onClick={onOpen}>{t("RzWDqY")}</Button>} />;
}
