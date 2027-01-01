import type { ReactNode } from "react";
import { Button, ConfirmModal } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { t } from "@/i18n";
import { isChannelMuted, useGuildSettings } from "@/stores";
import { updateChannelOverrideSettings } from "@/stores/actions/channels";
import { fetchLatestAuthorization, revokeAuthorization } from "@/stores/actions/connections";
import { useApplicationAuthorization } from "@/stores/applicationAuthorization";
import { useUserProfile } from "@/views/profile/profileStore";
import { showActionError } from "@/views/menus/alert";
import { openProject, useProjectAccess, useProjects } from "@/views/conjure/projects";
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

function useOwnedProject(applicationId: string | undefined) {
  const allowed = useProjectAccess();
  const { rows, status } = useProjects();
  const project = applicationId ? rows.find((row) => row.application_id === applicationId || row.preview_application_id === applicationId) : undefined;
  if (!allowed || !applicationId) return { owned: false };
  if (project?.owned) return { owned: true, project };
  return { owned: status === "success" ? false : null };
}

export function AppActions({ channel, user, report }: { channel: Channel; user: User; report: ReactNode }) {
  const { profile } = useUserProfile(user.id, null, { bot: true, type: "cached" });
  const application = profile?.application;
  const { hasAlreadyLinked } = useApplicationAuthorization(application?.id ?? null);
  const { owned, project } = useOwnedProject(application?.id ?? user.id);
  useGuildSettings(null);
  const muted = isChannelMuted(null, channel.id);
  return <div className="dmButtons">
    {application && (hasAlreadyLinked || project) && <>
      <Button size="small" variant={muted ? "secondary" : "danger"} onClick={() => openAppMute(channel.id)}>{t(muted ? "YqAjXy" : "w4m945")}</Button>
      {project ? <Button size="small" variant="secondary" onClick={() => openProject(project)}>{t("jMMrDM")}</Button>
        : owned === false && <Button size="small" variant="secondary" onClick={() => openModal((close) => <ConfirmModal title={t("DT39A+")} subtitle={t("QWGvxA", { applicationName: user.global_name ?? user.username })}
          confirmText={t("xUqheM")} variant="danger" onClose={close} onConfirm={() => deauthorize(application.id).catch(showActionError)} />)}>{t("xUqheM")}</Button>}
    </>}
    {owned !== true && report}
  </div>;
}
