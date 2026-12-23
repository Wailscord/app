import { useEffect } from "react";
import { Heading, Text } from "@/components/common";
import { t } from "@/i18n";
import { eventReport } from "@/stores/actions/messageReport";
import type { ScheduledEvent } from "@/stores/events";
import { useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { ReportDialog } from "@/views/chat/message/ReportMessage";
import { guildIconURL } from "@/utils";
import { guildAcronym } from "@/views/guilds/ordering";

export function ReportEvent({ event, owner, onClose }: { event: ScheduledEvent; owner: object; onClose(): void }) {
  const current = useUserStore((s) => s.authSession === owner);
  const guild = useGuild(event.guild_id);
  const connected = useLurkingStore((s) => s.connected);
  const active = current && connected;
  useEffect(() => { if (!active) onClose(); }, [active, onClose]);
  if (!active) return null;
  const { guild_id, id, channel_id } = event;
  return <ReportDialog fallback={t("IBA5wX")} onClose={onClose}
    create={(mounted) => eventReport({ guild_id, guild_scheduled_event_id: id, channel_id: channel_id ?? undefined }, mounted)}
    preview={guild && <section>
      <Heading level={3} variant="heading-xs/medium">{t("SDTOL7")}</Heading>
      <div className="channelReportCard" data-stage>
        <div className="channelReportName">
          <span className="channelReportIcon">{guild.icon ? <img src={guildIconURL(guild, 32)} alt="" /> : guildAcronym(guild.name)}</span>
          <Text variant="body-sm/normal">{guild.name}</Text>
        </div>
        <Text variant="body-md/semibold" color="text-strong">{event.name}</Text>
      </div>
    </section>} />;
}
