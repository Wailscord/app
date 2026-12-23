import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import type { Connection } from "@/views/guilds/onboarding";
import { getChannel } from "../channel";
import { getGuild } from "../guild";
import { can } from "../permission";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";
import { canEditServerProfile } from "./serverEditor";
import { validateConnections } from "./serverOnboardingConnections";
import { loadGuideDraft, saveGuideDraft, type GuideDraft } from "./serverOnboardingGuide";
import { promptPatch, type PromptDraft } from "./serverOnboardingPrompts";

export interface OnboardingDraft extends PromptDraft {
  guild_id: string;
  enabled: boolean;
  connections: Connection[];
  additional_connections: Connection[];
  guide: GuideDraft;
}

export function canManageOnboarding(id: string) {
  const guild = getGuild(id);
  return !!guild?.features.includes("COMMUNITY") && canEditServerProfile(id) && can(Permissions.MANAGE_ROLES, guild);
}

export function onboardingEditorSession(id: string, mounted: () => boolean) {
  return privatePanelSession(() => mounted() && canManageOnboarding(id));
}

function guard(ok: unknown): asserts ok {
  if (!ok) throw new Error(t("PD09Sl"));
}

function readOnboarding(id: string, data: Omit<OnboardingDraft, "guide">) {
  guard(data?.guild_id === id && typeof data.enabled === "boolean" && Array.isArray(data.default_channel_ids) &&
    data.default_channel_ids.every(snowflake) && Array.isArray(data.prompts) && (data.mode == null || data.mode === 0 || data.mode === 1));
  const ids = new Set<string>();
  function unique(value: string) {
    guard(snowflake(value) && !ids.has(value));
    ids.add(value);
  }
  for (const prompt of data.prompts) {
    unique(prompt?.id);
    guard(typeof prompt.title === "string" && prompt.title && typeof prompt.required === "boolean" && typeof prompt.single_select === "boolean" &&
      (prompt.type == null || prompt.type === 0 || prompt.type === 1) && Array.isArray(prompt.options));
    for (const answer of prompt.options) {
      unique(answer?.id);
      guard(typeof answer.title === "string" && answer.title && (answer.description == null || typeof answer.description === "string") &&
        (answer.channel_ids == null || Array.isArray(answer.channel_ids) && answer.channel_ids.every(snowflake)) &&
        (answer.role_ids == null || Array.isArray(answer.role_ids) && answer.role_ids.every(snowflake)));
    }
  }
  const connections = data.connections ?? [], additional_connections = data.additional_connections ?? [];
  for (const list of [connections, additional_connections]) {
    guard(Array.isArray(list) && list.every((item) => (item?.connection_type === 0 ? snowflake(item.application_id)
      : item?.connection_type === 1 && typeof item.provider_id === "string") &&
      (item.description == null || typeof item.description === "string")));
  }
  return { guild_id: id, enabled: data.enabled, prompts: data.prompts, mode: data.mode ?? 0,
    default_channel_ids: data.default_channel_ids, connections, additional_connections };
}

export async function loadOnboardingEditor(id: string, session: PrivatePanelSession): Promise<OnboardingDraft> {
  session.assertCurrent();
  const guild = getGuild(id);
  guard(guild);
  const [data, guide] = await Promise.all([
    session.request<Omit<OnboardingDraft, "guide">>("GET", `/guilds/${id}/onboarding`), loadGuideDraft(guild, session),
  ]);
  session.assertCurrent();
  return { ...readOnboarding(id, data), guide };
}

export async function topReadChannels(id: string, session: PrivatePanelSession) {
  const result = await session.request<unknown>("GET", `/guilds/${id}/top-read-channels`);
  return Array.isArray(result) ? result.filter((key) => snowflake(key) && getChannel(key)?.guild_id === id) : [];
}

type Update = { enabled: boolean } | { mode: number };
export async function updateOnboarding(id: string, session: PrivatePanelSession, update: Update) {
  session.assertCurrent();
  guard("mode" in update ? update.mode === 0 || update.mode === 1 : typeof update.enabled === "boolean");
  const body = "mode" in update ? { mode: update.mode } : { enabled: update.enabled };
  await session.request("PUT", `/guilds/${id}/onboarding`, body);
}

export async function saveOnboardingEditor(session: PrivatePanelSession, initial: OnboardingDraft, draft: OnboardingDraft,
  accept: (patch: Partial<OnboardingDraft>) => void) {
  const id = initial.guild_id;
  session.assertCurrent();
  guard(id === draft.guild_id && id === draft.guide.guild_id);
  function guild() {
    const current = getGuild(id);
    guard(current);
    return current;
  }
  const changedConnections = initial.connections !== draft.connections;
  const checkConnections = () => validateConnections(guild(), draft.connections, { session, original: initial.connections });
  if (changedConnections) checkConnections();
  const patch = promptPatch(guild(), initial, draft);
  if (patch.default_channel_ids || patch.prompts) {
    const check = () => {
      const current = promptPatch(guild(), initial, draft);
      guard(JSON.stringify(current) === JSON.stringify(patch));
    };
    await session.request("PUT", `/guilds/${id}/onboarding`, patch, undefined, check);
    accept(patch);
  }
  if (changedConnections) {
    const connections = draft.connections.map((item) => item.connection_type === 0
      ? { connection_type: item.connection_type, application_id: item.application_id, description: item.description }
      : { connection_type: item.connection_type, provider_id: item.provider_id, description: item.description });
    await session.request("PUT", `/guilds/${id}/onboarding`, { connections }, undefined, checkConnections);
    accept({ connections });
  }
  if (draft.guide !== initial.guide) {
    const guide = await saveGuideDraft(guild(), draft.guide, session);
    session.assertCurrent();
    accept({ guide });
  }
}
