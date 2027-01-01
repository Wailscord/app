import type { MenuEntry } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { FlagIcon } from "@/icons";
import { loadApplication } from "@/stores/applications";
import { useUserStore } from "@/stores/user";
import { ReportApp } from "@/views/chat/message/ReportMessage";
import { openModal } from "./shared";

async function reportApp(id: string, channelId: string) {
  const owner = useUserStore.getState().authSession;
  if (!owner) return;
  try {
    const app = await loadApplication(id);
    if (useUserStore.getState().authSession !== owner) return;
    openModal((close) => <ReportApp app={app} source={{ entrypoint: "app_channel_context_menu", channelId }} owner={owner} onClose={close} />);
  } catch { showToast(t("F8FvUy"), { kind: "error" }); }
}

export function useReportAppEntry(channel?: Channel): MenuEntry[] {
  const id = channel?.type === ChannelType.GUILD_APP ? channel.application_id : undefined;
  if (!channel || !id) return [];
  return [{ type: "item", id: "report-app", label: t("NgA5vp"), icon: FlagIcon, color: "danger", action: () => void reportApp(id, channel.id) }];
}
