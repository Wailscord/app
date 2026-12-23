import { useEffect, useState } from "react";
import { Button } from "@/components/common";
import { t } from "@/i18n";
import { CheckmarkLargeIcon, LinkIcon, ShareIcon } from "@/icons";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { eventLink, External, type ScheduledEvent } from "@/stores/events";
import { getGuild } from "@/stores/guild";
import { everyoneCanView } from "@/stores/permission";
import { getStage, useStageStore } from "@/stores/stage";
import { canInviteTo } from "@/stores/actions/invites";
import { inviteDestination, openInviteModal } from "@/views/menus/InviteFriends";
import { copyText } from "@/views/menus/shared";

function shareTarget(event: ScheduledEvent) {
  const guild = getGuild(event.guild_id);
  if (!guild) return;
  const external = event.entity_type === External;
  const channel = external ? inviteDestination(guild) : getChannel(event.channel_id);
  if (!channel || !external && !everyoneCanView(channel)) return;
  const stage = getStage(channel.id);
  return canInviteTo(guild.id, channel) || guild.vanity_url_code || stage?.invite_code ? channel : undefined;
}

export function EventShare({ event, occurrenceId }: { event: ScheduledEvent; occurrenceId?: string }) {
  const select = () => shareTarget(event);
  useStageStore(select);
  const channel = useAccess(select);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1000);
    return () => clearTimeout(timer);
  }, [copied]);
  const guild = getGuild(event.guild_id);
  if (channel && guild) return <Button size="small" variant="secondary" icon={ShareIcon} aria-label={t("Ej3B3Y")}
    onClick={() => openInviteModal(guild, channel, event)}>{t("RDE0Sc")}</Button>;
  return <Button size="small" variant="secondary" icon={copied ? CheckmarkLargeIcon : LinkIcon} disabled={copied} onClick={() => {
    copyText(eventLink(event.guild_id, event.id, occurrenceId));
    setCopied(true);
  }}>{t(copied ? "t5VZ88" : "WqhZss")}</Button>;
}
