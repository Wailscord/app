import { useEffect } from "react";
import { Heading } from "@/components/common";
import type { Channel } from "@/discord/types";
import { AnnouncementsIcon, CircleXIcon } from "@/icons";
import { t } from "@/i18n";
import type { ClientMessage } from "@/stores";
import { useCurrentUser } from "@/stores";
import { clearPublishBumps, dismissPublishBump, hidePublishBumps, usePublishBump } from "@/stores/publishBump";
import { usePublishAction } from "../message/PublishMessage";
import "./publishBump.css";

export function PublishBump({ message, channel }: { message: ClientMessage; channel: Channel }) {
  const shown = usePublishBump(message.id);
  const publish = usePublishAction(message, channel, useCurrentUser()?.id === message.author.id);
  if (!shown || !publish?.action) return null;
  return <div className="publishBump">
    <div className="publishBumpCard">
      <AnnouncementsIcon size="xs" />
      <Heading variant="heading-xs/medium">{t("hasZoU")}</Heading>
      <button type="button" className="publishBumpAction wc-focus-ring" onClick={() => { dismissPublishBump(message.id); publish.action(); }}>{t("MFGE51")}</button>
      <button type="button" className="publishBumpClose wc-focus-ring" aria-label={t("WAI6xu")} onClick={() => dismissPublishBump(message.id)}><CircleXIcon size="xs" /></button>
    </div>
    <button type="button" className="publishBumpHide wc-focus-ring" onClick={() => hidePublishBumps(channel.id)}>{t("efSkDm")}</button>
  </div>;
}

export function useClearPublishBumps(channelId: string) {
  useEffect(() => clearPublishBumps, [channelId]);
}
