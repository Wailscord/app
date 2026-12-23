import { Browser } from "@wailsio/runtime";
import { useState } from "react";
import { Button, Modal, Text } from "@/components/common";
import type { ApplicationRecord } from "@/discord/games";
import { t, tx } from "@/i18n";
import { isMock } from "@/platform/native";
import { getApplication, isApplicationRestricted } from "@/stores/applications";
import { useMember } from "@/stores/member";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUser, useCurrentUser, useUser } from "@/stores/user";
import { displayAvatarURL } from "@/utils/cdn";
import { userName } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import { MakeYourOwn } from "@/views/conjure/ContextComposer";
import { isCurrentProject, useProjectAccess, useProjects } from "@/views/conjure/projectIndex";
import { safeName, type Project } from "@/views/conjure/projects";
import { openUserProfileModal } from "./UserProfileModal";

interface Props {
  application: ApplicationRecord;
  userId: string;
  guildId?: string;
  onClose: () => void;
}

export function WidgetAttribution(props: Props) {
  const allowed = useProjectAccess();
  const viewer = useCurrentUser();
  const { application, userId } = props;
  if (!allowed || !viewer || viewer.id === userId || !snowflake(application.conjure_project_id) ||
    isApplicationRestricted(application, viewer.nsfw_allowed)) return null;
  return <Credit {...props} />;
}

function Credit({ application, userId, guildId, onClose }: Props) {
  const personal = useProjects();
  const shared = useProjects(guildId);
  const [review, setReview] = useState<Project>();
  const matches = (row: Project) => row.id === application.conjure_project_id && row.application_id === application.id &&
    row.supported_surfaces.includes(3) && isCurrentProject(row);
  const source = shared.rows.find(matches) ?? personal.rows.find(matches);
  const ownerId = source?.owner_user_id;
  const owner = useUser(ownerId);
  const member = useMember(guildId, ownerId);
  const hidden = useRelationshipStore(() => !!ownerId && isBlockedOrIgnored(ownerId));
  const creator = owner && !hidden && <>
    <img alt="" width={20} height={20} src={displayAvatarURL(owner, member, guildId, false, 32)} />
    <Text variant="body-sm/normal" color="text-subtle" lineClamp={1}>{tx("6/x9LD", { name: safeName(userName(owner)) })}</Text>
  </>;
  function openCreator() {
    if (!source || !owner || !isCurrentProject(source) || isBlockedOrIgnored(owner.id)) return;
    onClose();
    openUserProfileModal(owner.id, guildId);
  }
  const canCopy = source && !hidden && !(source.flags & 8) && (source.owned || (source.flags & 2) !== 0 ||
    !!source.guild_id && !!(source.flags & 1) && source.has_full_access);
  return <div className="up-widgetCredit">
    <div className="up-widgetClip"><div className="up-widgetByline">
      {creator && owner ? owner.id === userId ? <div>{creator}</div> :
        <button type="button" className="wc-focus-ring" onClick={openCreator}>{creator}</button>
        : <Text variant="body-sm/normal" color="text-subtle" lineClamp={1}>{t("BUJbp3")}</Text>}
    </div></div>
    <div className="up-widgetActions">
      {canCopy && <Button size="small" aria-haspopup="dialog" onClick={() => setReview(source)}>{t("XWgAfc")}</Button>}
      <MakeYourOwn closeSurface={onClose} />
    </div>
    {canCopy && source === review && <CopyReview source={source} application={application} userId={userId} close={() => setReview(undefined)} />}
  </div>;
}

function CopyReview({ source, application, userId, close }: Pick<Props, "application" | "userId"> & { source: Project; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function open() {
    if (busy || !snowflake(userId) || !isCurrentProject(source) || isBlockedOrIgnored(userId) || isBlockedOrIgnored(source.owner_user_id) ||
      getApplication(application.id) !== application || isApplicationRestricted(application, getCurrentUser()?.nsfw_allowed)) return;
    setBusy(true);
    try {
      if (!isMock) await Browser.OpenURL(`https://discord.com/users/${userId}`);
      close();
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <Modal title={t("XWgAfc")} size="small" className="up-serverReview" onClose={close} dismissable={!busy} footer={<>
    <Button disabled={busy} variant="secondary" onClick={close}>{t("4gTnU0")}</Button>
    <Button disabled={busy} submitting={busy} onClick={() => void open()}>{t("8L5bZG")}</Button>
  </>}>
    <Text>{t("PrV2rD", { projectName: safeName(application.name) })}</Text>
    <Text variant="body-sm/normal" color="text-subtle">{t("CONJURE_COPY_WIDGET")}</Text>
    {error && <Text role="alert" color="text-feedback-critical">{t("CONJURE_OPEN_FAILED")}</Text>}
  </Modal>;
}
