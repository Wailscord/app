import {
  canSetSummaries, feedOff, feedOn, messageMask, summaries, validEngagementFields,
  voiceMessagesExperiment, widgetChannelType, type WidgetSettings,
} from "@/stores/actions/serverEngagementPolicy";
import { hasPermission, Permissions } from "@/utils/permissions";
import type { GuildFixture } from "../fixtures/guilds";
import { HUB_EXPERIMENT_HASH } from "../fixtures/guildSpace";
import { channelPermissions } from "../permissions";
import type { MockState } from "../state";
import { fail, ok, type Route } from "./core";
import { managedGuild } from "./serverAccess";

const widgets = new WeakMap<MockState, Map<string, WidgetSettings>>();
const engagementFields = ["system_channel_id", "system_channel_flags", "default_message_notifications", "afk_channel_id", "afk_timeout"];

export function engagementFeatures(guild: GuildFixture): string[] {
  return canSetSummaries(guild.properties) ? [feedOff, feedOn, summaries] : [feedOff, feedOn];
}

export function validateMockEngagement(guild: GuildFixture, state: MockState, fields: Record<string, unknown>) {
  if ("widget_enabled" in fields || "widget_channel_id" in fields || "guild_space_settings" in fields) return fail(400, 50035, "Invalid server settings");
  const { features } = fields;
  const editingGuild = engagementFields.some((key) => key in fields);
  const before = guild.properties.features;
  const editingFeatures = Array.isArray(features) && engagementFeatures(guild).some((feature) => features.includes(feature) !== before.includes(feature));
  if (!editingGuild && !editingFeatures) return;
  if (!managedGuild(guild.id)) return fail(403, 50013, "Missing Permissions");
  if (editingFeatures && (features.includes(feedOn) !== before.includes(feedOn) || features.includes(feedOff) !== before.includes(feedOff)) &&
    features.includes(feedOn) === features.includes(feedOff)) return fail(400, 50035, "Invalid activity feed settings");
  const assignments = guild.properties.experiments?.assignments;
  const voice = assignments?.some(([id, bucket]) => id === voiceMessagesExperiment && bucket === 1);
  const hub = assignments?.some(([id, bucket]) => id === HUB_EXPERIMENT_HASH && (bucket === 1 || bucket === 2));
  const mask = messageMask(guild.properties, !!voice, !!hub);
  if (!validEngagementFields(guild.properties, fields, mask, (id, type) => {
    const channel = state.channels.get(id);
    return channel?.guild_id === guild.id && channel.type === type && hasPermission(channelPermissions(state)(channel), Permissions.VIEW_CHANNEL);
  })) return fail(400, 50035, "Invalid engagement settings");
}

export const engagementRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/widget$/, handler: ({ params: [id] }, state) => {
    if (!managedGuild(id)) return fail(403, 50013, "Missing Permissions");
    return ok(widgets.get(state)?.get(id) ?? { enabled: false, channel_id: null });
  } },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/widget$/, handler: ({ params: [id], body }, state) => {
    if (!managedGuild(id)) return fail(403, 50013, "Missing Permissions");
    const { enabled, channel_id } = body;
    if (typeof enabled !== "boolean" || channel_id !== null && typeof channel_id !== "string" || Object.keys(body).length !== 2) {
      return fail(400, 50035, "Invalid widget settings");
    }
    let settings = widgets.get(state);
    if (!enabled && channel_id !== (settings?.get(id)?.channel_id ?? null)) return fail(400, 50035, "Invalid widget channel");
    if (enabled && channel_id !== null) {
      const channel = state.channels.get(channel_id);
      if (channel?.guild_id !== id || !widgetChannelType(channel.type) ||
        !hasPermission(channelPermissions(state)(channel), Permissions.VIEW_CHANNEL | Permissions.CREATE_INSTANT_INVITE)) {
        return fail(400, 50035, "Invalid widget channel");
      }
    }
    if (!settings) { settings = new Map(); widgets.set(state, settings); }
    const next = { enabled, channel_id };
    settings.set(id, next);
    return ok(next);
  } },
];
