import { Checkbox, Text } from "@/components/common";
import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";
import { assetURL } from "@/utils";
import { DestinationIcon } from "@/views/chat/message/DestinationIcon";
import type { InviteRecipient } from "./activityInvite";

export function recipientName({ channel, label }: InviteRecipient) {
  return channel?.guild_id ? channel.name ?? label : label;
}

export function Recipient({ row, detail = row.detail, strong }: { row: InviteRecipient; detail?: string; strong?: boolean }) {
  return <>
    <DestinationIcon row={{ id: row.key, name: row.label, user: row.user, channel: row.channel, guild: row.channel?.guild_id, search: "" }} />
    <span className="activityInviteDestination">
      <Text tag="span" variant={strong ? "body-md/semibold" : "body-md/medium"} color={strong ? "text-strong" : "text-default"} lineClamp={1}><bdi>{recipientName(row)}</bdi></Text>
      {detail && <Text tag="span" variant="body-xs/normal" color={strong ? "text-muted" : "text-default"} lineClamp={1}><bdi>{detail}</bdi></Text>}
    </span>
  </>;
}

export function RecipientOption({ row, checked, disabled, reason, onToggle }: {
  row: InviteRecipient; checked: boolean; disabled: boolean; reason?: string; onToggle(): void;
}) {
  const voice = row.channel?.type === ChannelType.GUILD_VOICE;
  return <button type="button" role="checkbox" aria-checked={checked} aria-label={voice ? `Voice chat: ${recipientName(row)}` : undefined}
    className="activityShareOption wc-focus-ring" disabled={disabled} onClick={onToggle}>
    <Recipient row={row} detail={reason} strong />
    <Checkbox displayOnly checked={checked} disabled={disabled} />
  </button>;
}

export function NoRecipients() {
  return <div className="activityShareEmpty">
    <img src={assetURL("822cb9ca19556451.svg")} alt="" />
    <Text variant="body-md/normal" color="text-muted">{t("V6nAfF")}</Text>
  </div>;
}
