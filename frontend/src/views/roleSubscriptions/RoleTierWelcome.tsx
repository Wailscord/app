import { Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { ChevronSmallRightIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { historyBarrier, useAccess } from "@/stores/channelAccess";
import { useChannel } from "@/stores/channel";
import { useGuild } from "@/stores/guild";
import { emojiURL } from "@/utils/cdn";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { benefitChannelName } from "./benefits";
import type { RoleCheckout, SubscriptionBenefit } from "./data";
import { SubscribeSparkleIcon } from "./SubscribeSparkleIcon";
import "./roleSubscriptions.css";

function UnlockedChannel({ benefit, guildId, close }: { benefit: SubscriptionBenefit; guildId: string; close(): void }) {
  const channel = useChannel(benefit.ref_id);
  const accessible = useAccess(() => channel != null && !historyBarrier(channel, guildId));
  return <li><button type="button" className="wc-focus-ring" disabled={!accessible} onClick={() => { close(); if (channel) navigate(channelPath(guildId, channel.id)); }}>
    {benefit.emoji_id || benefit.emoji_name ? <AccessoryEmoji emoji={{ id: benefit.emoji_id ?? null, name: benefit.emoji_name ?? null }} size={20} /> :
      <SubscribeSparkleIcon size="custom" width={20} height={20} color="var(--creator-revenue-locked-channel-icon)" />}
    <span><Text variant="body-md/medium" color="text-strong">{benefitChannelName(channel)}</Text><Text variant="body-sm/normal" color="interactive-text-default">{benefit.description}</Text></span>
    <ChevronSmallRightIcon size="md" />
  </button></li>;
}

export function RoleTierWelcome({ checkout: { listing, guildId }, close }: { checkout: RoleCheckout; close(): void }) {
  const emojis = useGuild(guildId)?.emojis.filter((emoji) => emoji.roles?.includes(listing.role_id)) ?? [];
  const channels = listing.role_benefits.benefits.filter((benefit) => benefit.ref_type === 1).slice(0, emojis.length ? 3 : 4);
  const [emoji] = emojis;
  return <div className="roleTierWelcome">
    <p>{tx("oi3gip", { tier: listing.name })}</p>
    {channels.length > 0 && <><Text variant="body-sm/medium" className="roleTierWelcomeLabel">{t("w0CQ01")}</Text>
      <ul>{channels.map((benefit) => <UnlockedChannel key={benefit.ref_id} benefit={benefit} guildId={guildId} close={close} />)}</ul></>}
    {emoji?.id && <><Text variant="body-sm/medium" className="roleTierWelcomeLabel">{t("6Y1FLi")}</Text>
      <div className="roleTierWelcomeEmoji"><img src={emojiURL(emoji.id, emoji.animated ?? false, 48)} alt="" width={48} height={48} />
        <div><Text variant="body-md/medium" color="text-strong">{t("PrKk4n")}</Text><Text variant="body-sm/normal" color="interactive-text-default">{t("2ICUkG", { count: emojis.length })}</Text></div></div></>}
  </div>;
}
