import type { Channel, Message } from "@/discord/types";
import { Popout } from "@/components/common";
import { TicketIcon } from "@/icons";
import { tx, type FormatValues } from "@/i18n";
import { useMember, useRelationship, useUser } from "@/stores";
import { assetURL, displayName } from "@/utils";
import { UserPopout } from "@/views/profile";
import { Username } from "../Header";
import { SystemRow } from "./SystemRow";
import "./applicationSystemMessage.css";

export function ApplicationSystemMessage({ message, channel, compact }: { message: Message; channel: Channel; compact: boolean }) {
  const author = useUser(message.author.id) ?? message.author;
  const member = useMember(channel.guild_id, author.id);
  const relationship = useRelationship(author.id);
  const application = message.application;
  const bot = application?.bot;
  const values: FormatValues = {
    username: displayName(author, member, channel.guild_id == null ? relationship : undefined),
    usernameHook: (_children, key) => <Username key={key} user={author} channel={channel} />,
    applicationName: application?.name,
    otherUsername: application?.name,
    otherUsernameHook: (children, key) => bot == null ? children : <Popout key={key} position="right" align="top" renderPopout={({ closePopout }) => <UserPopout userId={bot.id} guildId={channel.guild_id} channelId={channel.id} onClose={closePopout} />}>
      <button type="button" className="applicationSystemName">{children}</button>
    </Popout>,
    helpCenterLink: "https://support.discord.com/hc/en-us/articles/15104189280151",
  };
  const premium = message.type === 32;
  const added = message.type === 33;
  const key = premium ? application != null ? "dXdgno" : "O829Uu" : added ? application != null ? "J8SaGy" : "+6V2sd" : application != null ? "eGCDak" : "sAX6rs";
  const icon = premium ? <TicketIcon size="md" className="applicationSystemTicket" /> : <img src={assetURL(added ? "8b9de960da063cb9.svg" : "53e42368b1409f1a.svg")} alt="" />;
  return <SystemRow message={message} compact={compact} icon={icon}>{tx(key, values)}</SystemRow>;
}
