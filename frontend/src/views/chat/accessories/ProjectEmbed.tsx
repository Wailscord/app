import { useEffect, useState } from "react";
import { Avatar, Button, Popout, Text } from "@/components/common";
import type { ApplicationRecord } from "@/discord/games";
import type { Channel } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { AppsIcon, LockIcon, RobotIcon, ShieldIcon, UserCircleIcon, UserIcon, WindowTopIcon } from "@/icons";
import { openContentLink } from "@/markdown/links";
import { useFetchedUser } from "@/stores/actions/people";
import { canLaunchMainActivity, hasProjectRoom, openActivityBookmark } from "@/stores/actions/mainActivity";
import {
  canCopyProject, loadSharedProject, sharedProjectKey, useSharedProjects, type SharedProject, type SharedProjectStatus,
} from "@/stores/actions/sharedProjects";
import { useAccess } from "@/stores/channelAccess";
import { isJoinedGuild } from "@/stores/guild";
import { useMember } from "@/stores/member";
import { getCurrentUserId } from "@/stores/user";
import { applicationIconURL, displayAvatarURL } from "@/utils/cdn";
import { useProjectAccess } from "@/views/conjure/projects";
import { MemberName } from "@/views/guilds/review/MemberName";
import { UserPopout } from "@/views/profile";
import { displayName } from "@/utils/names";
import type { ProjectLink } from "../message/conjureLinks";
import "@/views/conjure/projectList.css";
import "./projectEmbed.css";

const APP_CHANNEL = 1, ACTIVITY = 8;
const kinds: { surfaces: number[]; icon: typeof AppsIcon; label: MessageKey }[] = [
  { surfaces: [1, 2, 8], icon: AppsIcon, label: "BM4Ymz" },
  { surfaces: [5, 6], icon: RobotIcon, label: "EbvC13" },
  { surfaces: [3], icon: UserCircleIcon, label: "Jipr29" },
  { surfaces: [7], icon: WindowTopIcon, label: "0mGHfU" },
  { surfaces: [4], icon: ShieldIcon, label: "tiMvei" },
];
const patterns = ["dots", "grid", "waves", "diagonal"];
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function coverSeed(id: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x1000193);
  return hash >>> 0;
}

function Cover({ application }: { application: ApplicationRecord }) {
  const [failed, setFailed] = useState(false);
  const { cover_image: cover, conjure_project_id: id } = application;
  const seed = coverSeed(id ?? "");
  return <span className="projectEmbedCover">
    {cover && !failed ? <img src={applicationIconURL(application.id, cover, 640)} alt="" onError={() => setFailed(true)} />
      : <span aria-hidden data-gradient={seed % 8} data-pattern={patterns[Math.floor(seed / 8) % patterns.length]} />}
  </span>;
}

function Icon({ application }: { application: ApplicationRecord }) {
  const [failed, setFailed] = useState(false);
  if (application.icon && !failed) {
    return <img className="projectEmbedIcon" src={applicationIconURL(application.id, application.icon, 96)} width={48} height={48} alt="" onError={() => setFailed(true)} />;
  }
  let hash = 0;
  for (let i = 0; i < application.id.length; i++) hash = (hash * 31 + application.id.charCodeAt(i)) >>> 0;
  const name = application.name.replace(/^[\s\p{Cf}]+/u, "");
  const initial = graphemes.segment(name).containing(0)?.segment.toLocaleUpperCase();
  return <span aria-hidden className="conjure-project-icon projectEmbedIcon" data-tile={hash % 9} style={{ width: 48, height: 48, fontSize: 24 }}>
    {initial || <AppsIcon size="custom" width={20} height={20} color="currentColor" />}
  </span>;
}

function Tags({ project }: { project: SharedProject }) {
  const kind = kinds.find(({ surfaces }) => surfaces.some((surface) => project.supported_surfaces?.includes(surface)));
  const personal = project.install_scope === "user";
  if (!kind && !personal) return null;
  return <ul className="projectEmbedTags theme-dark">
    {kind && <li><kind.icon size="xxs" color="currentColor" /><Text tag="span" variant="body-xs/medium" color="none">{t(kind.label)}</Text></li>}
    {personal && <li><UserIcon size="xxs" color="currentColor" /><Text tag="span" variant="body-xs/medium" color="none">{t("KxFFKT")}</Text></li>}
  </ul>;
}

function Creator({ userId, channel }: { userId: string; channel: Channel }) {
  const user = useFetchedUser(userId);
  const guildId = channel.guild_id ?? undefined;
  const member = useMember(guildId, userId);
  if (!user) return null;
  return <>
    <Avatar size={24} src={displayAvatarURL(user, member, guildId, false, 48)} aria-hidden />
    <div className="projectEmbedCreator">
      <Text variant="body-xs/normal" color="text-subtle" lineClamp={1}>{t("RfW4Z7")}</Text>
      <Popout position="right" renderPopout={({ closePopout }) => <UserPopout userId={userId} guildId={guildId} channelId={channel.id} onClose={closePopout} />}>
        <button type="button" className="wc-focus-ring"><Text tag="span" variant="body-xs/medium" color="text-default" lineClamp={1}>
          {guildId ? <MemberName user={user} member={member} guildId={guildId} /> : displayName(user)}</Text></button>
      </Popout>
    </div>
  </>;
}

function canOpen({ application, project }: Extract<SharedProjectStatus, { type: "ready" }>) {
  const surfaces = project.supported_surfaces;
  if (!surfaces?.length || project.install_scope !== "guild" || project.application_id !== application.id ||
    !project.guild_id || !isJoinedGuild(project.guild_id)) return false;
  return surfaces.includes(ACTIVITY) && canLaunchMainActivity(application) || surfaces.includes(APP_CHANNEL) && hasProjectRoom(application);
}

function ProjectCard({ status, link, channel, current }: {
  status: Extract<SharedProjectStatus, { type: "ready" | "app" }>; link: ProjectLink; channel: Channel; current: () => boolean;
}) {
  const { application } = status;
  const project = status.type === "ready" ? status.project : undefined;
  const openable = useAccess(() => status.type === "ready" && canOpen(status));
  const name = project?.name && !project.supported_surfaces?.length ? project.name : application.name;
  const description = application.description?.trim();
  const account = getCurrentUserId();
  const copyable = status.type === "ready" && !!account && canCopyProject(status, account);
  function open() {
    if (account && current()) void openActivityBookmark(application.id, {}, account);
  }
  return <div className="projectEmbed">
    <Cover application={application} />
    {openable && <div className="projectEmbedOpen"><Button variant="overlay-primary" size="small" onClick={open}>{t("Cia+A8")}</Button></div>}
    {project && <Tags project={project} />}
    <div className="projectEmbedContent">
      <Icon application={application} />
      <div className="projectEmbedText">
        <Text variant="body-md/medium" color="text-strong" lineClamp={1}>{name}</Text>
        {description && <Text variant="body-xs/normal" color="text-subtle" lineClamp={3}>{description}</Text>}
      </div>
      {status.type === "app" && <Text variant="body-xs/normal" color="text-muted">{t("2DSRxV")}</Text>}
    </div>
    <div className="projectEmbedFooter">
      <div>{project && <Creator userId={project.owner_user_id} channel={channel} />}</div>
      <Button size="small" disabled={!copyable} onClick={() => { if (current()) openContentLink(link.href); }}>{t("XWgAfc")}</Button>
    </div>
  </div>;
}

export function ProjectEmbed({ link, channel, current }: { link: ProjectLink; channel: Channel; current: () => boolean }) {
  const allowed = useProjectAccess();
  const { applicationId, ticket } = link;
  const status = useSharedProjects((state) => state.status.get(sharedProjectKey(applicationId, ticket)));
  useEffect(() => {
    if (allowed) void loadSharedProject(applicationId, ticket, current);
  }, [allowed, applicationId, ticket, current]);
  if (!allowed || !status || status.type === "unavailable") return null;
  if (status.type !== "ready" && status.type !== "app") return <div className="projectEmbed projectEmbedNotice">
    <LockIcon size="sm" color="currentColor" />
    <Text variant="body-sm/medium" color="text-muted">{t(status.type === "expired" ? "wahvH2" : "mQma36")}</Text>
  </div>;
  return <ProjectCard status={status} link={link} channel={channel} current={current} />;
}
