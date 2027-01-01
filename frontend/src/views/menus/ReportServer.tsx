import { useEffect } from "react";
import { Heading, Text, type MenuEntry } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { FlagIcon } from "@/icons";
import { guildReport } from "@/stores/actions/messageReport";
import { useExperimentBucket } from "@/stores/experiments";
import { isUnavailable } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useCan, useUserStore } from "@/stores";
import { guildIconURL } from "@/utils";
import { Permissions } from "@/utils/permissions";
import { ReportDialog } from "@/views/chat/message/ReportMessage";
import { guildAcronym } from "@/views/guilds/ordering";
import { openModal } from "./shared";

function ReportServer({ guild, owner, onClose }: { guild: Guild; owner: object | null; onClose: () => void }) {
  const current = useUserStore((state) => state.authSession === owner), connected = useLurkingStore((state) => state.connected);
  const active = current && connected;
  useEffect(() => { if (!active) onClose(); }, [active, onClose]);
  if (!active) return null;
  const icon = guildIconURL(guild, 32);
  return <ReportDialog fallback={t("Aen9eh")} onClose={onClose} create={(mounted) => guildReport(guild.id, mounted)}
    preview={<section>
      <Heading level={3} variant="heading-xs/medium">{t("nTe4HC")}</Heading>
      <div className="channelReportCard" data-stage>
        <div className="channelReportName">
          <span className="channelReportIcon" aria-hidden>{icon ? <img src={icon} alt="" /> : guildAcronym(guild.name)}</span>
          <Text variant="body-sm/normal">{guild.name}</Text>
        </div>
      </div>
    </section>} />;
}

export function useReportServerEntry(guild: Guild, withIcon = false): MenuEntry[] {
  const enabled = useExperimentBucket("2026-11-iar-guild-reporting-desktop") === 1;
  const admin = useCan(Permissions.ADMINISTRATOR, guild);
  if (!enabled || admin || isUnavailable(guild.id)) return [];
  return [{ type: "item", id: "report-guild", label: t("Aen9eh"), icon: withIcon ? FlagIcon : undefined, action: () => {
    const owner = useUserStore.getState().authSession;
    openModal((close) => <ReportServer guild={guild} owner={owner} onClose={close} />);
  } }];
}
