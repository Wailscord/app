import type { GuildSpaceSettings } from "@/discord/guildSpace";
import type { Channel, Guild } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { getGuildExperimentBucket } from "../experiments";
import { getGuild } from "../guild";
import { guildSpaceExperimentEnabled } from "../guildSpaceAccess";
import { can } from "../permission";
import { privatePanelSession } from "./privatePanelSession";
import { canEditServerProfile } from "./serverEditor";
import {
  canSetSummaries, engagementValues, feedOff, feedOn, messageMask, sameWidget, summaries,
  validEngagementFields, voiceMessagesExperiment, widgetChannelType,
  type EngagementDraft, type EngagementValues, type WidgetSettings,
} from "./serverEngagementPolicy";
import { publicProfile } from "./serverProfileData";

function changed(): never { throw new DOMException("Engagement settings changed", "AbortError"); }

export function canInviteToWidget(guildId: string, channel: Channel | undefined) {
  return channel?.guild_id === guildId && widgetChannelType(channel.type) && can(Permissions.VIEW_CHANNEL | Permissions.CREATE_INSTANT_INVITE, channel);
}

export function validWidgetChange(id: string, before: WidgetSettings, next: WidgetSettings) {
  if (!next.enabled) return next.channel_id === before.channel_id;
  return next.channel_id === null || canInviteToWidget(id, getChannel(next.channel_id));
}

function readWidget(id: string, value: WidgetSettings & { guild_id?: string }) {
  if (typeof value?.enabled !== "boolean" || value.guild_id !== undefined && value.guild_id !== id ||
    value.channel_id !== null && !snowflake(value.channel_id)) changed();
  return { enabled: value.enabled, channel_id: value.channel_id };
}

export interface WidgetDraft { original: WidgetSettings; value: WidgetSettings; visible: boolean }

export function serverWidgetEditor(id: string, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && canEditServerProfile(id) && !useStreamerMode.getState().enabled);
  const path = `/guilds/${id}/widget`;
  const read = async () => readWidget(id, await session.request<WidgetSettings>("GET", path));
  let original: WidgetSettings | undefined;
  return {
    async load(): Promise<WidgetDraft> {
      const [widget, profile] = await Promise.all([
        read(), session.request<{ id: string; visibility: number }>("GET", `/guilds/${id}/profile`),
      ]);
      session.assertCurrent();
      if (profile?.id !== id) changed();
      original = widget;
      return { original, value: widget, visible: publicProfile(profile.visibility) };
    },
    async save(draft: WidgetDraft): Promise<WidgetDraft> {
      const next = readWidget(id, draft.value);
      const check = () => {
        if (original !== draft.original || !validWidgetChange(id, draft.original, next)) changed();
      };
      session.assertCurrent();
      check();
      const current = await read();
      session.assertCurrent();
      check();
      if (!sameWidget(current, next)) {
        if (!sameWidget(current, draft.original)) changed();
        const result = await session.request<WidgetSettings>("PATCH", path, next, undefined, check);
        session.assertCurrent();
        check();
        if (!sameWidget(readWidget(id, result), next)) changed();
      }
      original = next;
      return { ...draft, original, value: next };
    },
  };
}

function validFields(guild: Guild, fields: Record<string, unknown>) {
  const mask = messageMask(guild, getGuildExperimentBucket(guild.id, voiceMessagesExperiment) === 1, guildSpaceExperimentEnabled(guild.id));
  return validEngagementFields(guild, fields, mask, (id, type) => {
    const channel = getChannel(id);
    return channel?.guild_id === guild.id && channel.type === type && can(Permissions.VIEW_CHANNEL, channel);
  });
}

export function validGuildChanges(guild: Guild, { base, changes }: EngagementDraft) {
  const current = engagementValues(guild);
  for (const key of Object.keys(changes) as (keyof EngagementValues)[]) {
    if (!Object.hasOwn(current, key) || current[key] !== base[key]) return false;
  }
  if (changes.system_channel_flags !== undefined && current.system_channel_id !== base.system_channel_id ||
    changes.afk_timeout !== undefined && current.afk_channel_id !== base.afk_channel_id ||
    changes.summaries !== undefined && !canSetSummaries(guild)) return false;
  return validFields(guild, changes);
}

function guildPatch(guild: Guild, draft: EngagementDraft) {
  const { activity, summaries: enabled, ...fields } = draft.changes;
  if (enabled === undefined && activity === undefined) return fields;
  const features = new Set(guild.features);
  if (enabled !== undefined) {
    if (enabled) features.add(summaries);
    else features.delete(summaries);
  }
  if (activity !== undefined) {
    features.delete(activity ? feedOff : feedOn);
    features.add(activity ? feedOn : feedOff);
  }
  return { ...fields, features: [...features] };
}

function sameField(a: unknown, b: unknown) {
  return a === b || Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((feature) => b.includes(feature));
}

export function sameHub(a: GuildSpaceSettings | undefined, b: GuildSpaceSettings | undefined) {
  return a?.enabled === b?.enabled && a?.publish_status === b?.publish_status;
}

export function serverEngagementEditor(id: string, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && canEditServerProfile(id));
  const path = `/guilds/${id}`;
  return {
    async saveGuild(draft: EngagementDraft) {
      session.assertCurrent();
      const before = getGuild(id) ?? changed();
      const patch: Record<string, unknown> = guildPatch(before, draft);
      const check = () => {
        const current = getGuild(id);
        if (!current || !validGuildChanges(current, draft) || patch.features && !sameField(before.features, current.features)) changed();
      };
      const result = await session.request<Guild>("PATCH", path, patch, undefined, check);
      session.assertCurrent();
      const current = getGuild(id) ?? changed();
      if (result?.id !== id || !validFields(before, patch) || !validFields(current, patch) ||
        draft.changes.summaries !== undefined && !canSetSummaries(current)) changed();
      const update: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(patch)) {
        if (!sameField(value, result[key])) changed();
        if (sameField(current[key], value)) continue;
        if (!sameField(current[key], before[key])) changed();
        update[key] = value;
      }
      if (Object.keys(update).length) emit("GUILD_UPDATE", { id, ...update });
    },
    async saveHub(before: GuildSpaceSettings | undefined, enabled: boolean) {
      const body = enabled ? { enabled } : { enabled, publish_status: 0 };
      const check = () => {
        if (!guildSpaceExperimentEnabled(id) || !sameHub(getGuild(id)?.guild_space_settings, before)) changed();
      };
      const saved = await session.request<GuildSpaceSettings>("PATCH", `${path}/space/settings`, body, undefined, check);
      session.assertCurrent();
      if (!guildSpaceExperimentEnabled(id) || saved?.enabled !== enabled ||
        (saved.publish_status !== undefined && saved.publish_status !== 0 && saved.publish_status !== 1) || !enabled && saved.publish_status !== 0) changed();
      const current = getGuild(id)?.guild_space_settings;
      const settings = { enabled, publish_status: saved.publish_status ?? before?.publish_status };
      if (sameHub(current, settings)) return;
      if (!sameHub(current, before)) changed();
      emit("GUILD_UPDATE", { id, guild_space_settings: settings });
    },
  };
}
