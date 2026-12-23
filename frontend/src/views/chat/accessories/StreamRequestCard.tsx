import { Button, Text } from "@/components/common";
import { gameIsRestricted, type ApplicationRecord } from "@/discord/games";
import type { Channel, Message } from "@/discord/types";
import { t } from "@/i18n";
import type { EmbeddedDirectoryApplication } from "@/stores/appDirectoryEmbed";
import { isAgeRestrictedChannel, isPrivateChannel, useChannel } from "@/stores/channel";
import { useCurrentUser } from "@/stores/user";
import { StreamRequestText, useStreamAction, useStreamRequestVisible } from "@/views/audio/StreamRequest";
import { AppEmbed, RestrictedApp, useMessageApplication } from "./AppDirectoryEmbeds";

interface Props { channel: Channel; message: Message }

function Request({ channel, message, app }: Props & { app?: EmbeddedDirectoryApplication & ApplicationRecord }) {
  const action = useStreamAction(message, channel, app);
  const button = !action.own && <Button fullWidth variant={app ? "overlay-primary" : "brand"} disabled={action.disabled}
    onClick={event => {
      event.stopPropagation();
      if (event.isTrusted) void action.open();
    }}>{action.label}</Button>;
  const text = <StreamRequestText message={message} channel={channel} />;
  if (!app) return <div className="appDirectoryEmbed streamRequest">
    <div className="appEmbedBody"><Text variant="body-md/semibold">{text}</Text>{button}</div>
  </div>;
  return <AppEmbed className="streamRequest" app={app} header={t("nAyuPp")} title={app.name} button={button}>
    <Text tag="span" variant="body-xs/normal" color="none" className="appEmbedCategory" lineClamp={3}>{text}</Text>
  </AppEmbed>;
}

function GameRequest({ id, ...props }: Props & { id: string }) {
  const app = useMessageApplication(id, true);
  const user = useCurrentUser();
  if (!app || !user) return null;
  if (gameIsRestricted(app, user.nsfw_allowed === true && (isPrivateChannel(props.channel) || isAgeRestrictedChannel(props.channel)))) {
    return <RestrictedApp invitation adult={user.nsfw_allowed === true} />;
  }
  return <Request {...props} app={app} />;
}

export function StreamRequestCard({ message, channel }: Props) {
  const current = useChannel(channel.id);
  const visible = useStreamRequestVisible(message, current ?? channel);
  if (!current || !visible) return null;
  const id = message.application?.id;
  return id ? <GameRequest message={message} channel={current} id={id} /> : <Request message={message} channel={current} />;
}
