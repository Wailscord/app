import { Button } from "@/components/common";
import { gameIsRestricted } from "@/discord/games";
import type { Channel, Message } from "@/discord/types";
import { ShopSparkleIcon } from "@/icons";
import { t } from "@/i18n";
import { getChannel, getCurrentUser, isAgeRestrictedChannel, isPrivateChannel, useCurrentUser } from "@/stores";
import { getPublicActivity } from "@/stores/applications";
import { snowflake } from "@/utils/snowflake";
import { openAppStore } from "@/views/discoverApps/actions";
import { useMessageApplication } from "./AppDirectoryEmbeds";
import { useShopSource } from "./useShopSource";

interface Props { message: Message; channel: Channel }

export function InteractionStore({ message, channel }: Props) {
  const current = useShopSource(message, channel, "interaction");
  const id = message.application_id;
  if (!current || !snowflake(id) || !snowflake(message.id) || !current() ||
    (!message.author.bot && !message.author.system) || (message.guild_id != null && message.guild_id !== channel.guild_id) ||
    (message.application?.id != null && message.application.id !== id) || (message.webhook_id != null && message.webhook_id !== id)) return null;
  return <StoreButton message={message} channel={channel} id={id} current={current} />;
}

function StoreButton({ message, channel, id, current }: Props & { id: string; current: () => boolean }) {
  const app = useMessageApplication(id, true);
  const user = useCurrentUser();
  if (!app || app.storefront_available !== true || !app.name || !user ||
    (!message.author.system && (app.bot?.id ?? id) !== message.author.id)) return null;
  const restricted = (source: Channel) => gameIsRestricted(app, getCurrentUser()?.nsfw_allowed === true && (isPrivateChannel(source) || isAgeRestrictedChannel(source)));
  if (restricted(channel)) return null;
  function browse() {
    const source = getChannel(channel.id);
    if (!current() || !source || !app || getPublicActivity(id) !== app || restricted(source)) return;
    openAppStore(app, { guildId: source.guild_id });
  }
  return <Button className="interactionStore" size="small" icon={ShopSparkleIcon} onClick={browse}>{t("XDRjs5", { appName: app.name })}</Button>;
}
