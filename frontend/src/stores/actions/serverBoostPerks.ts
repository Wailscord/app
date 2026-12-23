import type { Guild } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { can } from "../permission";
import { DiscordAPIError } from "./messages";
import type { PrivatePanelSession } from "./privatePanelSession";
import { boostImages, canChangeBoostImage, validBoostImage, validVanityCode } from "./serverBoostPerksPolicy";
import { canEditServerProfile } from "./serverEditor";

type Fields = Required<Pick<Guild, "banner" | "splash" | "premium_progress_bar_enabled">>;

export function boostFields(guild: Guild): Fields {
  return { banner: guild.banner ?? null, splash: guild.splash ?? null, premium_progress_bar_enabled: guild.premium_progress_bar_enabled ?? false };
}

export interface BoostChanges {
  before: Fields;
  patch: Partial<Fields>;
}

export interface BoostVanity {
  code: string;
  uses: number;
  error?: { code: number };
}

interface VanityEdit {
  before: string;
  code: string;
  saved: (value: BoostVanity) => void;
}

function changed(): never {
  throw new DOMException("Server boost settings changed", "AbortError");
}

function editable(id: string) {
  const guild = getGuild(id);
  if (!guild || !canEditServerProfile(id)) changed();
  return guild;
}

function currentCode(id: string) {
  const guild = editable(id);
  if (!can(Permissions.ADMINISTRATOR, guild) || !guild.features.includes("VANITY_URL") || hideInstantInvites(useStreamerMode.getState())) changed();
  return guild.vanity_url_code ?? "";
}

function readVanity(response: BoostVanity, id: string): BoostVanity {
  if (!response || ("guild_id" in response && response.guild_id !== id) || (response.code !== null && !validVanityCode(response.code)) ||
    !Number.isSafeInteger(response.uses) || response.uses < 0 || (response.error != null && !Number.isInteger(response.error.code))) changed();
  return { code: response.code ?? "", uses: response.uses, error: response.error };
}

export async function loadBoostVanity(session: PrivatePanelSession, id: string) {
  const before = currentCode(id);
  const validate = () => { if (before !== currentCode(id)) changed(); };
  const response = await session.request<BoostVanity>("GET", `/guilds/${id}/vanity-url`, undefined, undefined, validate);
  session.assertCurrent();
  validate();
  const value = readVanity(response, id);
  if (value.code !== before) emit("GUILD_UPDATE", { id, vanity_url_code: value.code || null });
  return value;
}

const fields = [...boostImages, "premium_progress_bar_enabled"] as const;

export function boostConflict(guild: Guild, { before, patch }: BoostChanges, saved?: Partial<Fields>) {
  const current = boostFields(guild);
  return fields.some((key) => key in patch && (current[key] !== before[key] && current[key] !== saved?.[key] ||
    key !== "premium_progress_bar_enabled" && !canChangeBoostImage(guild, key, patch[key])));
}

function guildResponse(id: string, patch: Partial<Fields>, response: Guild) {
  if (response?.id !== id) changed();
  const saved: Partial<Fields> = {};
  for (const key of boostImages) {
    if (!(key in patch)) continue;
    const value = response[key];
    if (patch[key] === null ? value !== null : typeof value !== "string" || !/^[\w-]{1,128}$/.test(value)) changed();
    saved[key] = value;
  }
  if ("premium_progress_bar_enabled" in patch) {
    if (response.premium_progress_bar_enabled !== patch.premium_progress_bar_enabled) changed();
    saved.premium_progress_bar_enabled = response.premium_progress_bar_enabled;
  }
  return saved;
}

export async function saveBoostPerks(session: PrivatePanelSession, id: string, changes: BoostChanges | undefined, vanity?: VanityEdit) {
  session.assertCurrent();
  const validateGuild = () => {
    if (changes && boostConflict(editable(id), changes)) changed();
  };
  if (changes) {
    const { patch } = changes;
    if (!Object.keys(patch).every((key) => fields.some((field) => field === key)) ||
      ("premium_progress_bar_enabled" in patch && typeof patch.premium_progress_bar_enabled !== "boolean") ||
      boostImages.some((key) => key in patch && !validBoostImage(patch[key]))) changed();
  }
  if (vanity && vanity.code !== vanity.before) {
    const validate = () => {
      validateGuild();
      if (currentCode(id) !== vanity.before || !validVanityCode(vanity.code)) changed();
    };
    const response = await session.request<BoostVanity>("PATCH", `/guilds/${id}/vanity-url`, { code: vanity.code }, undefined, validate);
    session.assertCurrent();
    const current = currentCode(id);
    const value = readVanity(response, id);
    if (value.error) throw new DiscordAPIError(400, { code: value.error.code });
    if (value.code.toLowerCase() !== vanity.code.toLowerCase() || current !== vanity.before && current !== value.code) changed();
    if (current !== value.code) emit("GUILD_UPDATE", { id, vanity_url_code: value.code || null });
    vanity.saved(value);
  }
  if (!changes || !fields.some((key) => key in changes.patch)) return;
  const response = await session.request<Guild>("PATCH", `/guilds/${id}`, changes.patch, undefined, validateGuild);
  session.assertCurrent();
  const saved = guildResponse(id, changes.patch, response);
  const guild = editable(id);
  if (boostConflict(guild, changes, saved)) changed();
  if (fields.some((key) => key in saved && guild[key] !== saved[key])) emit("GUILD_UPDATE", { id, ...saved });
}
