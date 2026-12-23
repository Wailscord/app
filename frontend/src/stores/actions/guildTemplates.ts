import type { ChannelType, User } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { getGuildChannels } from "../channel";
import { canViewGuildContent } from "../channelAccess";
import { queueCodedLink, visibleLinkLookups } from "../codedLinks";
import { defineStore, touch } from "../core";
import { on } from "../dispatcher";
import { getGuild } from "../guild";
import { can } from "../permission";
import { api, DiscordAPIError } from "./messages";

export interface GuildTemplate {
  code: string;
  name: string;
  description: string | null;
  creator?: User;
  creator_id: string;
  usage_count: number;
  source_guild_id: string;
  updated_at: string;
  created_at: string;
  is_dirty: boolean | null;
  serialized_source_guild: {
    id?: string | number;
    channels: { id: string | number; name: string; type: ChannelType; parent_id?: string | number | null }[];
    roles: { id: string | number; name: string; color?: number }[];
  };
}

export function canManageTemplate(guildId: string): boolean {
  const guild = getGuild(guildId);
  return !!guild && canViewGuildContent(guildId) && can(Permissions.MANAGE_GUILD, guild) &&
    getGuildChannels(guildId).every((channel) => can(Permissions.VIEW_CHANNEL, channel));
}

function checkCode(code: string) {
  if (!/^[a-zA-Z0-9-]{1,128}$/.test(code)) throw new Error(t("z78Oz5"));
}

export function sharedTemplatePath(code: string): string {
  checkCode(code);
  return `/guilds/templates/${code}`;
}

function checkedTemplate(value: GuildTemplate, code?: string, guildId?: string): GuildTemplate {
  if (!value?.code || (code && value.code !== code) || (guildId && value.source_guild_id !== guildId) ||
    typeof value.name !== "string" || !value.name ||
    !Array.isArray(value.serialized_source_guild?.channels) || !Array.isArray(value.serialized_source_guild.roles)) {
    throw new Error(t("z78Oz5"));
  }
  checkCode(value.code);
  return value;
}

const initial = () => ({ v: 0, templates: new Map<string, GuildTemplate | null>(), changed: new Set<string>() });
export const useTemplateLinks = defineStore(initial);
const pending = visibleLinkLookups();
on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => useTemplateLinks.setState(initial(), true));

function publish(code: string, value: GuildTemplate | null) {
  pending.cancel(code);
  useTemplateLinks.getState().templates.set(code, value);
  touch(useTemplateLinks);
}

export const useTemplateChanged = (guildId: string) => useTemplateLinks((state) => state.changed.has(guildId));
export function hideTemplateTip(guildId: string) {
  const changed = new Set(useTemplateLinks.getState().changed);
  if (changed.delete(guildId)) useTemplateLinks.setState({ changed });
}

on<string>("GUILD_TEMPLATE_ACCEPT_SUCCESS", (code) => {
  const value = useTemplateLinks.getState().templates.get(code);
  if (value) publish(code, { ...value, usage_count: (value.usage_count ?? 0) + 1 });
});

async function readTemplate(code: string, signal?: AbortSignal) {
  return checkedTemplate(await api<GuildTemplate>("GET", sharedTemplatePath(code), undefined, undefined, undefined, signal), code);
}

export async function resolveGuildTemplate(code: string): Promise<GuildTemplate> {
  const { templates } = useTemplateLinks.getState();
  const previous = templates.get(code);
  const current = () => templates === useTemplateLinks.getState().templates && templates.get(code) === previous;
  try {
    const value = await readTemplate(code);
    if (current()) publish(code, value);
    return value;
  } catch (error) {
    if (current() && error instanceof DiscordAPIError && error.status === 404) publish(code, null);
    throw error;
  }
}

export function watchTemplateLink(code: string, visible: () => boolean) {
  if (!visible() || useTemplateLinks.getState().templates.has(code)) return;
  return pending.watch(code, visible, async (signal, current) => {
    let value: GuildTemplate | null | undefined;
    try {
      value = await queueCodedLink(signal, async () => current() ? readTemplate(code, signal) : undefined);
    } catch { value = null; }
    if (value !== undefined && current()) publish(code, value);
  });
}

export type TemplateChange =
  | { action: "create"; name: string; description: string }
  | { action: "edit"; code: string; name: string; description: string }
  | { action: "sync"; code: string }
  | { action: "delete"; code: string };

export async function guildTemplate(guildId: string, change?: TemplateChange): Promise<GuildTemplate | null> {
  if (!canManageTemplate(guildId)) throw new Error(t("f0IPAG"));
  const path = `/guilds/${guildId}/templates`;
  const code = change && "code" in change ? change.code : undefined;
  if (code != null) checkCode(code);
  let result: GuildTemplate | null;
  if (!change) {
    const templates = await api<GuildTemplate[]>("GET", path);
    if (!Array.isArray(templates)) throw new Error(t("4sILBU"));
    result = templates[0] ?? null;
  } else if (change.action === "delete") {
    await api("DELETE", `${path}/${code}`);
    result = null;
  } else if (change.action === "sync") {
    result = await api<GuildTemplate>("PUT", `${path}/${code}`);
  } else {
    const name = change.name.trim();
    const description = change.description.trim();
    if (name.length < 2) throw new Error(t("IHAlh1"));
    if (name.length > 100) throw new Error(t("ONSqYd", { min: 2, max: 100 }));
    if (description.length > 120) throw new Error(t("ONSqYd", { min: 0, max: 120 }));
    result = code ? await api<GuildTemplate>("PATCH", `${path}/${code}`, { name, description })
      : await api<GuildTemplate>("POST", path, { name, description });
  }
  if (!canManageTemplate(guildId)) throw new Error(t("f0IPAG"));
  if (result === null) {
    hideTemplateTip(guildId);
    if (code) publish(code, null);
    return null;
  }
  const template = checkedTemplate(result, code, guildId);
  if (change) hideTemplateTip(guildId);
  else if (template.is_dirty) useTemplateLinks.setState(({ changed }) => ({ changed: new Set(changed).add(guildId) }));
  publish(template.code, template);
  return template;
}
