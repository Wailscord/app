import type { MouseEvent } from "react";
import { ContextMenu, openContextMenu, Tooltip, type MenuEntry } from "@/components/common";
import { t } from "@/i18n";
import { GameControllerIcon, IdIcon, LinkIcon } from "@/icons";
import { gameIsRestricted } from "@/discord/games";
import { can, getChannel, getSelectedChannelId, isDeveloperMode, useUserSetting } from "@/stores";
import { useGameRecord } from "@/stores/actions/statusGames";
import { useCurrentUser } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { insertComposerText } from "@/views/composer";
import { gameAssetURL } from "@/views/gameProfile/media";
import { openGameProfile } from "@/views/gameProfile/open";
import { openAlert } from "@/views/menus/alert";
import { copyText } from "@/views/menus/shared";

function openGameMenu(event: MouseEvent, gameId: string, name: string, developer: boolean) {
  const channelId = getSelectedChannelId(), channel = getChannel(channelId);
  const items: MenuEntry[] = [{ type: "item", id: "game-profile-item", label: t("f7aVGn"), action: () => openGameProfile(gameId) }];
  if (channelId && channel && (channel.guild_id == null || can(Permissions.SEND_MESSAGES, channel))) items.push({
    type: "item", id: "mention", label: t("P8tvKG"), action: () => insertComposerText({ channelId, plainText: `@${name}`, rawText: `<@$${gameId}>` }) });
  items.push({ type: "separator" }, { type: "item", id: "copy-link", label: t("WqhZss"), icon: LinkIcon, action: () => copyText(`https://discord.com/games/${gameId}`) });
  if (developer) items.push({ type: "item", id: `devmode-copy-id-${gameId}`, label: t("SHQGPj"), icon: IdIcon, action: () => copyText(gameId) });
  openContextMenu(event, (close) => <ContextMenu aria-label={t("Hf9fuS")} items={items} onClose={close} />);
}

export function GameMention({ gameId, inert }: { gameId: string; inert?: boolean }) {
  const record = useGameRecord(gameId);
  const nsfw = useCurrentUser()?.nsfw_allowed;
  const developer = useUserSetting(isDeveloperMode);
  const game = record && !gameIsRestricted(record, nsfw) ? record : undefined;
  const name = game?.name ?? t("11pdXZ");
  const icon = game && gameAssetURL(game.id, game.media?.icon, 32);
  const label = <>{icon ? <img className="gameMentionIcon" src={icon} alt="" draggable={false} /> : <GameControllerIcon size="xxs" color="currentColor" className="gameMentionIcon" />}{name}</>;
  if (inert) return <span className="mention wrapper gameMention" data-mention-game-id={gameId}>{label}</span>;
  const mention = <button type="button" className="mention wrapper interactive gameMention" data-mention-game-id={gameId}
    onContextMenu={game && ((event) => openGameMenu(event, gameId, name, developer))} onClick={(event) => {
      event.stopPropagation();
      if (game) openGameProfile(gameId);
      else openAlert({ title: t("C5biF4"), body: t("3Dy1Rh") });
    }}>{label}</button>;
  return game ? <Tooltip text={`@game ${name}`} delay={750}>{mention}</Tooltip> : mention;
}
