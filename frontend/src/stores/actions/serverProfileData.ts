import { snowflake } from "@/utils/snowflake";
import type { GuildProfileData } from "./guilds";

export const NAME_LIMIT = 100;
export const DESCRIPTION_LIMIT = 300;
export const MAX_TRAITS = 5;
export const MAX_TRAIT_LENGTH = 24;
export const MAX_PROFILE_GAMES = 20;

export interface ProfileTrait {
  position: number;
  label: string;
  emoji_id?: string | null;
  emoji_name?: string | null;
  emoji_animated?: boolean | null;
}

export interface ServerProfile extends GuildProfileData {
  visibility: number;
  brand_color_primary: string | null;
  traits: ProfileTrait[];
  game_application_ids: string[];
}

export interface ProfileDraft {
  name: string;
  description: string;
  icon: string | null;
  custom_banner: string | null;
  brand_color_primary: string | null;
  visibility: number;
  traits: ProfileTrait[];
  game_application_ids: string[];
}

export function publicProfile(visibility: number) {
  return visibility === 1 || visibility === 3;
}

export function profileVisibility(makePrivate: boolean, original: number) {
  return makePrivate ? 2 : original === 3 ? 3 : 1;
}

export function validProfileName(name: unknown): name is string {
  return typeof name === "string" && name.trim().length >= 2 && name.length <= NAME_LIMIT;
}

export function validProfileTraits(traits: unknown): traits is ProfileTrait[] {
  if (!Array.isArray(traits) || traits.length > MAX_TRAITS) return false;
  const positions = new Set<number>();
  for (const trait of traits) {
    if (!trait || typeof trait.label !== "string" || !trait.label.length || trait.label.length > MAX_TRAIT_LENGTH ||
      !Number.isInteger(trait.position) || trait.position < 0 || trait.position >= MAX_TRAITS || positions.has(trait.position) ||
      trait.emoji_id != null && !snowflake(trait.emoji_id) || trait.emoji_animated != null && typeof trait.emoji_animated !== "boolean" ||
      trait.emoji_name != null && (typeof trait.emoji_name !== "string" || trait.emoji_name.length > 100)) return false;
    positions.add(trait.position);
  }
  return true;
}

export function validProfileGames(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.length <= MAX_PROFILE_GAMES && ids.every(snowflake) && new Set(ids).size === ids.length;
}

export function validProfileColor(color: unknown): color is string | null {
  return color === null || typeof color === "string" && /^#[\da-f]{6}$/i.test(color);
}

export function validProfileMedia(value: unknown, existing: unknown) {
  if (value === null) return true;
  if (typeof value !== "string") return false;
  if (value === existing) return true;
  const prefix = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,/.exec(value)?.[0];
  if (!prefix) return false;
  const length = value.length - prefix.length;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return length > 0 && length % 4 === 0 && length * 3 / 4 - padding <= 10_485_760 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(value.slice(prefix.length));
}

function mediaHash(value: unknown) {
  return value == null || typeof value === "string" && /^[\w-]{1,128}$/.test(value);
}

export function readServerProfile(id: string, value: ServerProfile): ServerProfile {
  const color = value?.brand_color_primary === "" ? null : value?.brand_color_primary ?? null;
  if (!snowflake(id) || value?.id !== id || !validProfileName(value.name) ||
    value.description != null && (typeof value.description !== "string" || value.description.length > 300) ||
    !mediaHash(value.icon_hash) || !mediaHash(value.custom_banner_hash) || !validProfileColor(color) ||
    ![0, 1, 2, 3].includes(value.visibility) || !validProfileTraits(value.traits ?? []) || !validProfileGames(value.game_application_ids ?? []) ||
    value.features != null && (!Array.isArray(value.features) || !value.features.every((feature) => typeof feature === "string"))) {
    throw new Error("Invalid server profile");
  }
  return { ...value, brand_color_primary: color, traits: value.traits ?? [], game_application_ids: value.game_application_ids ?? [] };
}

export function profileDraft(profile: ServerProfile): ProfileDraft {
  const traits: ProfileTrait[] = Array.from({ length: MAX_TRAITS }, (_, position) => ({ position, label: "" }));
  for (const trait of profile.traits) traits[trait.position] = trait;
  return {
    name: profile.name, description: profile.description ?? "", icon: profile.icon_hash ?? null,
    custom_banner: profile.custom_banner_hash ?? null, brand_color_primary: profile.brand_color_primary,
    visibility: profile.visibility, traits, game_application_ids: profile.game_application_ids,
  };
}

export function profileChanged(saved: ProfileDraft, draft: ProfileDraft) {
  return saved.name !== draft.name || saved.description !== draft.description || saved.icon !== draft.icon ||
    saved.brand_color_primary !== draft.brand_color_primary || saved.custom_banner !== draft.custom_banner ||
    saved.visibility !== draft.visibility || saved.game_application_ids.length !== draft.game_application_ids.length ||
    saved.game_application_ids.some((id, i) => draft.game_application_ids[i] !== id) || saved.traits.some((trait, i) => {
      const next = draft.traits[i];
      return trait.label !== next.label || (trait.emoji_id ?? null) !== (next.emoji_id ?? null) ||
        (trait.emoji_name ?? null) !== (next.emoji_name ?? null) ||
        !!trait.emoji_animated !== !!next.emoji_animated;
    });
}

export function profileBody(draft: ProfileDraft): ProfileDraft {
  const traits: ProfileTrait[] = [];
  draft.traits.forEach(({ label, emoji_id, emoji_name, emoji_animated }, position) => {
    if (!label.length) return;
    const trait: ProfileTrait = { position, label };
    if (emoji_id) trait.emoji_id = emoji_id;
    if (emoji_name) trait.emoji_name = emoji_name;
    if (emoji_animated != null) trait.emoji_animated = emoji_animated;
    traits.push(trait);
  });
  return {
    name: draft.name, description: draft.description, icon: draft.icon, custom_banner: draft.custom_banner,
    brand_color_primary: draft.brand_color_primary, visibility: draft.visibility, traits,
    game_application_ids: draft.game_application_ids,
  };
}
