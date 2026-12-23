import { Button, ConfirmModal } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { t } from "@/i18n";
import { isChannelMuted, useGuildSettings } from "@/stores";
import { updateChannelOverrideSettings } from "@/stores/actions/channels";
import { fetchLatestAuthorization, revokeAuthorization } from "@/stores/actions/connections";
import { useApplicationAuthorization } from "@/stores/applicationAuthorization";
import { useUserProfile } from "@/views/profile/profileStore";
import { showActionError } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";

function openAppMute(channelId: string) {
  const muted = isChannelMuted(null, channelId);
  openModal((close) => <ConfirmModal title={t(muted ? "4rg7cA" : "uAmAiL")} subtitle={t(muted ? "5vton6" : "mscFJU")} confirmText={t(muted ? "YqAjXy" : "w4m945")}
    variant={muted ? undefined : "danger"} onClose={close}
    onConfirm={() => updateChannelOverrideSettings(null, channelId, { muted: !muted }).catch(showActionError)} />);
}

async function deauthorize(applicationId: string) {
  const grant = await fetchLatestAuthorization(applicationId);
  if (grant) await revokeAuthorization(grant);
}

export function AppActions({ channel, user }: { channel: Channel; user: User }) {
  const { profile } = useUserProfile(user.id, null, { bot: true, type: "cached" });
  const application = profile?.application;
  const { hasAlreadyLinked } = useApplicationAuthorization(application?.id ?? null);
  useGuildSettings(null);
  if (!application || !hasAlreadyLinked) return null;
  const muted = isChannelMuted(null, channel.id);
  return <div className="welcomeButtons">
    <Button size="small" variant={muted ? "secondary" : "danger"} onClick={() => openAppMute(channel.id)}>{t(muted ? "YqAjXy" : "w4m945")}</Button>
    <Button size="small" variant="secondary" onClick={() => openModal((close) => <ConfirmModal title={t("DT39A+")} subtitle={t("QWGvxA", { applicationName: user.global_name ?? user.username })}
      confirmText={t("xUqheM")} variant="danger" onClose={close} onConfirm={() => deauthorize(application.id).catch(showActionError)} />)}>{t("xUqheM")}</Button>
  </div>;
}
