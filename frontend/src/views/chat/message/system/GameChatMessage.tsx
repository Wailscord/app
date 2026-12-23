import { Anchor, Text } from "@/components/common";
import type { Channel, Message } from "@/discord/types";
import { tx } from "@/i18n";
import { GameControllerIcon, RefreshIcon } from "@/icons";
import { useAccess } from "@/stores/channelAccess";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { applicationIconURL } from "@/utils/cdn";
import { useMessageApplication } from "../../accessories/AppDirectoryEmbeds";
import { MessageType } from "../../constants";
import { Username } from "../Header";
import { gameChatApplicationId, gameChatVisible } from "./gameChatCopy";
import { SystemRow } from "./SystemRow";

interface Props { message: Message; channel: Channel; compact: boolean }

function GameNotice({ message, channel, compact, id }: Props & { id: string }) {
  const app = useMessageApplication(id, true);
  const visible = useAccess(() => app && gameChatVisible(app, channel));
  if (!visible || !app || app.id !== id) return null;
  const linked = message.type === MessageType.CHANNEL_LINKED_TO_LOBBY;
  const icon = linked ? <RefreshIcon size="sm" color="var(--status-positive)" /> : <GameControllerIcon size="sm" />;
  const help = `https://support.discord.com/hc/articles/${linked ? "29216887858967" : "27893392334359"}`;
  return <SystemRow message={message} compact={compact} icon={icon} timestamp={linked}>
    {tx(linked ? "mAtJTC" : "m7Lwas", {
      username: message.author.username, usernameHook: (_text, key) => <Username key={key} user={message.author} channel={channel} />,
      applicationName: app.name, gameName: app.name,
      applicationNameHook: (text, key) => <Text key={key} tag="span" variant="body-md/semibold" color="text-strong">{text}</Text>,
      gameIconHook: (text, key) => <span className="gameChatName" key={key}>
        {app.icon && <img alt="" width={16} height={16} src={applicationIconURL(app.id, app.icon, 32)} />} {text}
      </span>,
      helpdeskArticle: help, $link: (text, key) => <Anchor key={key} href={help}>{text}</Anchor>,
    })}
  </SystemRow>;
}

export function GameChatMessage(props: Props) {
  const { message, channel } = props;
  const hidden = useStreamerMode(hidePersonalInformation);
  const blocked = useRelationshipStore(() => isBlockedOrIgnored(message.author.id));
  const id = useAccess(() => !hidden && !blocked && gameChatApplicationId(message, channel));
  return id ? <GameNotice {...props} id={id} /> : null;
}
