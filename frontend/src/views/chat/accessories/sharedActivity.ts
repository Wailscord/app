import { isActivityRecord } from "@/discord/embeddedActivities";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import type { Component } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";

export const ACTIVITY_COMPONENT = 16;
export const ACTIVITY_EMBED = 1 << 5;


function text(value: unknown): value is string {
  return typeof value === "string" && value.length <= 2048 && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value);
}

const optionalText = (value: unknown) => value === undefined || text(value);
const title = (value: unknown) => text(value) && value.trim() !== "";
const number = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const date = (value: unknown) => text(value) && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));

function trait(value: unknown) {
  return isActivityRecord(value) && number(value.type) && (value.is_live === undefined || typeof value.is_live === "boolean") &&
    (value.first_time === undefined || typeof value.first_time === "boolean") &&
    (value.resurrected_last_played === undefined || date(value.resurrected_last_played)) &&
    [value.duration_seconds, value.range, value.marathon, value.streak_count_days, value.trending, value.aggregate_count, value.count]
      .every((field) => field === undefined || number(field));
}

function artist(value: unknown) {
  return isActivityRecord(value) && title(value.name) && optionalText(value.external_id);
}

function media(value: unknown) {
  return isActivityRecord(value) && number(value.provider) && (value.media_type === undefined || number(value.media_type)) &&
    optionalText(value.title) && optionalText(value.parent_title) && optionalText(value.external_id) &&
    optionalText(value.external_parent_id) && optionalText(value.image_url) &&
    (value.artists === undefined || Array.isArray(value.artists) && value.artists.length <= 100 && value.artists.every(artist));
}

export function isSharedActivity(value: unknown): value is MemberActivityEntry {
  if (!isActivityRecord(value) || !snowflake(value.id) || value.author_type !== 1 || !snowflake(value.author_id) ||
    value.original_id !== undefined && !snowflake(value.original_id) || value.channel_id !== undefined && !snowflake(value.channel_id) ||
    value.expires_at !== undefined && !date(value.expires_at) || !Array.isArray(value.participants) || value.participants.length > 100 ||
    !value.participants.includes(value.author_id) || !value.participants.every(snowflake) || new Set(value.participants).size !== value.participants.length ||
    !Array.isArray(value.traits) || value.traits.length > 32 || !value.traits.every(trait)) return false;
  const extra = value.extra;
  if (!isActivityRecord(extra) || !optionalText(extra.type)) return false;
  switch (value.content_type) {
    case 1: case 3:
      return snowflake(extra.application_id) && title(extra.game_name) && (extra.platform === undefined || number(extra.platform));
    case 2:
      return snowflake(extra.application_id) && title(extra.media_title) && optionalText(extra.media_subtitle) &&
        optionalText(extra.media_assets_large_image) && optionalText(extra.media_assets_large_text) && optionalText(extra.url);
    case 5:
      return Array.isArray(extra.entries) && extra.entries.length > 0 && extra.entries.length <= 100 &&
        extra.entries.every((item: unknown) => isActivityRecord(item) && media(item.media)) && title(extra.entries[0]?.media?.title);
    case 6: return artist(extra.artist) && media(extra.media);
    case 8: return snowflake(extra.application_id) && title(extra.activity_name);
    default: return false;
  }
}

export function replacesActivityEmbed(components?: Component[]) {
  let found = false;
  for (const component of components ?? []) {
    if (component?.type !== ACTIVITY_COMPONENT) continue;
    if (!isSharedActivity(component.content_inventory_entry)) return false;
    found = true;
  }
  return found;
}
