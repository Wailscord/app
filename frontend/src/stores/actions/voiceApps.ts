import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import { getChannel } from "../channel";
import { canEditChannel, canViewGuildContent } from "../channelAccess";
import { voiceAppEnabled } from "../channelActivity";
import { emit, onDispatch } from "../dispatcher";
import { isJoinedGuild } from "../guild";
import { publicApplications, type InstalledApplication } from "./guildIntegrations";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";

interface Project {
  id: string;
  name: string;
  owner_user_id: string;
  guild_id?: string | null;
  preview_guild_id?: string | null;
  application_id?: string | null;
  preview_application_id?: string | null;
  flags?: number;
  has_full_access?: boolean;
}

interface VoiceApp {
  id: string;
  projectId: string;
  name: string;
  image?: Pick<InstalledApplication, "id" | "name" | "icon">;
}

export interface VoiceAppSelection {
  guildId: string;
  channelId: string;
  previous: string | null;
  app: VoiceApp | null;
  session: PrivatePanelSession;
}

export interface VoiceAppChoices {
  rows: VoiceApp[];
  current?: InstalledApplication;
  failed: boolean;
  session: PrivatePanelSession;
  select(id: string | null): VoiceAppSelection | undefined;
}

export function canEditVoiceApp(channel: Channel | undefined) {
  return !!channel?.guild_id && voiceAppEnabled(channel) && isJoinedGuild(channel.guild_id) &&
    canViewGuildContent(channel.guild_id) && canEditChannel(channel);
}

function available(project: Project, guildId: string, account: string, guildList: boolean): project is Project & { application_id: string } {
  if (!snowflake(project?.owner_user_id) || !snowflake(project.application_id) || typeof project.id !== "string" || !project.id ||
    typeof project.name !== "string" || !project.name.trim()) return false;
  if (project.owner_user_id === account) return project.guild_id === guildId || project.preview_guild_id === guildId ||
    (project.guild_id == null && project.preview_guild_id == null);
  return guildList && project.guild_id === guildId && project.has_full_access === true &&
    Number.isInteger(project.flags) && ((project.flags ?? 0) & 1) !== 0;
}

async function projects(session: PrivatePanelSession, guildId: string) {
  const [owned, shared] = await Promise.allSettled([
    session.request<Project[]>("GET", "/conjure/users/@me/projects"),
    session.request<Project[]>("GET", "/conjure/projects", undefined, { guild_id: [guildId] }),
  ]);
  session.assertCurrent();
  const byApp = new Map<string, Project>();
  const previews = new Set<string>();
  let failed = false;
  for (const list of [owned, shared]) {
    if (list.status !== "fulfilled" || !Array.isArray(list.value)) {
      failed = true;
      continue;
    }
    for (const project of list.value) {
      if (snowflake(project?.preview_application_id)) previews.add(project.preview_application_id);
      if (available(project, guildId, session.account, list === shared)) byApp.set(project.application_id, project);
    }
  }
  for (const id of previews) byApp.delete(id);
  return { byApp, failed };
}

function supportsVoice(app: InstalledApplication | undefined, project: Project) {
  return Array.isArray(app?.embedded_surfaces) && app.embedded_surfaces.includes(2) &&
    (app.conjure_project_id == null || app.conjure_project_id === project.id);
}

export async function loadVoiceApps(guildId: string, channelId: string, mounted: () => boolean): Promise<VoiceAppChoices> {
  const session = privatePanelSession(() => {
    const channel = getChannel(channelId);
    return mounted() && channel?.guild_id === guildId && canEditVoiceApp(channel);
  });
  session.assertCurrent();
  const { byApp, failed } = await projects(session, guildId);
  const ids = new Set(byApp.keys());
  const assigned = getChannel(channelId)?.application_id;
  if (snowflake(assigned)) ids.add(assigned);
  for (const project of byApp.values()) if (snowflake(project.preview_application_id)) ids.add(project.preview_application_id);
  const metadata = await publicApplications(session, [...ids]).catch(() => undefined);
  session.assertCurrent();
  const rows: VoiceApp[] = [];
  for (const [id, project] of byApp) {
    if (!supportsVoice(metadata?.get(id), project)) continue;
    const icon = metadata?.get(project.preview_application_id ?? id);
    const image = icon && typeof icon.icon === "string" ? { id: icon.id, icon: icon.icon, name: project.name } : undefined;
    rows.push({ id, name: project.name, projectId: project.id, image });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return {
    rows, session, failed: !metadata || failed && !rows.length, current: assigned ? metadata?.get(assigned) : undefined,
    select(id) {
      const previous = getChannel(channelId)?.application_id ?? null;
      if (id === previous) return;
      const app = id === null ? null : rows.find(row => row.id === id);
      if (app === undefined) return;
      return { guildId, channelId, previous, app, session };
    },
  };
}

export async function writeVoiceApp(selection: VoiceAppSelection, channel: Channel, patch: Partial<Channel>, assertWritable: () => void) {
  const { app, previous, guildId, channelId, session } = selection;
  const id = app?.id ?? null;
  let changed = false;
  const beforeWrite = () => {
    assertWritable();
    if (changed || channel.guild_id !== guildId || getChannel(channelId) !== channel || (channel.application_id ?? null) !== previous) {
      throw new DOMException(t("4P+Xgt"), "AbortError");
    }
  };
  session.assertCurrent();
  beforeWrite();
  const off = onDispatch(({ t, d }) => {
    const update = d as { project_id: string; project?: Project; removed?: boolean };
    if (app && t === "CONJURING_PROJECT_UPDATE" && update.project_id === app.projectId && (update.removed || update.project)) changed = true;
  });
  try {
    if (app) {
      const fresh = (await projects(session, guildId)).byApp.get(app.id);
      if (!fresh || fresh.id !== app.projectId || fresh.name !== app.name ||
        !supportsVoice((await publicApplications(session, [app.id])).get(app.id), fresh)) throw new Error(t("4P+Xgt"));
    }
    const result = await session.request<Channel>("PATCH", `/channels/${channelId}`, { ...patch, application_id: id }, undefined, beforeWrite);
    session.assertCurrent();
    const latest = getChannel(channelId);
    if (!latest || result.id !== channelId || result.guild_id !== guildId || result.type !== ChannelType.GUILD_VOICE ||
      (result.application_id ?? null) !== id) throw new Error(t("4P+Xgt"));
    if ((latest.application_id ?? null) === id) return;
    if ((latest.application_id ?? null) !== previous) throw new Error(t("4P+Xgt"));
    emit("CHANNEL_UPDATE", { ...latest, ...patch, application_id: app?.id });
  } finally { off(); }
}
