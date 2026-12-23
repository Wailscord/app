import { Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { historyBarrier, useAccess } from "@/stores/channelAccess";
import { useChannel } from "@/stores/channel";
import { useGuild } from "@/stores/guild";
import { emojiURL } from "@/utils/cdn";
import type { RoleCheckout, SubscriptionBenefit } from "./data";
import "./roleSubscriptions.css";

function UnlockedChannel({ benefit, guildId, close }: { benefit: SubscriptionBenefit; guildId: string; close(): void }) {
  const channel = useChannel(benefit.ref_id);
  const accessible = useAccess(() => channel != null && !historyBarrier(channel, guildId));
  const name = channel?.name ?? `[${t("bz1PZX")}]`;
  return <li>
    <div>{accessible && channel ? <button type="button" className="wc-focus-ring" onClick={() => { close(); navigate(channelPath(guildId, channel.id)); }}>{name}</button> :
      <strong>{name}</strong>}
      <Text variant="body-sm/normal">{benefit.description}</Text></div>
    {benefit.emoji_id && <img src={emojiURL(benefit.emoji_id, false, 24)} alt={benefit.emoji_name ?? ""} width={24} height={24} />}
  </li>;
}

export function RoleTierWelcome({ checkout: { listing, guildId }, close }: { checkout: RoleCheckout; close(): void }) {
  const emojis = useGuild(guildId)?.emojis.filter((emoji) => emoji.roles?.includes(listing.role_id)) ?? [];
  const channels = listing.role_benefits.benefits.filter((benefit) => benefit.ref_type === 1).slice(0, 3);
  const [emoji] = emojis;
  return <div className="roleTierWelcome">
    <p>{tx("oi3gip", { tier: listing.name })}</p>
    {channels.length > 0 && <><Text variant="body-xs/normal">{t("w0CQ01")}</Text>
      <ul>{channels.map((benefit) => <UnlockedChannel key={benefit.ref_id} benefit={benefit} guildId={guildId} close={close} />)}</ul></>}
    {emoji?.id && <><Text variant="body-xs/medium">{t("6Y1FLi")}</Text>
      <div className="roleTierWelcomeEmoji"><img src={emojiURL(emoji.id, emoji.animated ?? false, 48)} alt="" width={40} height={40} />
        <div><Text variant="body-md/medium" color="text-strong">{t("PrKk4n")}</Text><Text variant="body-sm/normal">{t("2ICUkG", { count: emojis.length })}</Text></div></div></>}
  </div>;
}
