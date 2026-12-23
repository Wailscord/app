import { useState } from "react";
import { Text, Tooltip } from "@/components/common";
import { canOpenGameProfile } from "@/discord/games";
import type { Channel, Message } from "@/discord/types";
import { t } from "@/i18n";
import { ShopIcon } from "@/icons";
import type { GameServerShare } from "@/markdown/gameServers";
import { useCurrentUser } from "@/stores";
import { useGameRecord } from "@/stores/actions/statusGames";
import { navigate } from "@/router";
import { hostingEnabled, useHostingEnabled } from "@/stores/gameServerAccess";
import { gameAssetURL } from "@/views/gameProfile/media";
import { MediaWarning } from "./attachments";
import { GameServerConnect } from "./GameServerConnect";
import { usePrivateShareSource } from "./useShopSource";
import "./gameServerEmbeds.css";

function GameServerCard({ server, current }: { server: GameServerShare; current(): boolean }) {
  const user = useCurrentUser();
  const record = useGameRecord(server.game_id);
  const game = user && record && canOpenGameProfile(record, user.nsfw_allowed) ? record : undefined;
  const cover = gameAssetURL(server.game_id, game?.media?.cover, 256);
  const shop = useHostingEnabled();
  const subtitle = [game?.name, server.plan_name].filter(Boolean).join("  •  ");
  return <section className="gameServerCard" aria-label={server.name}>
    {cover && <img className="gameServerBackdrop" src={cover} alt="" draggable={false} />}
    <header><span className="gameServerTile" aria-hidden>{cover ? <img src={cover} alt="" draggable={false} /> : server.name}</span>
      <div><Text variant="heading-sm/semibold">{server.name}</Text>
        {subtitle && <Text variant="body-sm/medium" color="text-muted">{subtitle}</Text>}
      </div>
      {shop && <Tooltip text={t("F5W36W")}><button type="button" className="gameServerShop wc-focus-ring" aria-label={t("F5W36W")}
        onClick={() => { if (current() && hostingEnabled()) navigate("/shop?tab=game-servers"); }}><ShopIcon size="sm" /></button></Tooltip>}
    </header>
    <GameServerConnect server={server} current={current} cover={cover} />
  </section>;
}

interface Props {
  message: Message;
  channel: Channel;
  servers: ReadonlyMap<string, GameServerShare>;
  spoiler: boolean;
}

export function GameServerEmbeds({ message, channel, servers, spoiler }: Props) {
  const current = usePrivateShareSource(message, channel);
  const [revealed, setRevealed] = useState<Message>();
  if (!current) return null;
  if (spoiler && revealed !== message) return <MediaWarning warning="spoiler" onReveal={() => setRevealed(message)} />;
  return Array.from(servers, ([code, server]) => <GameServerCard key={code} server={server} current={current} />);
}
