import type { EmbeddedActivityApplication } from "@/discord/embeddedActivities";
import { create } from "zustand";
import type { Channel, Sticker } from "@/discord/types";
import { indexStickerPacks, validSticker } from "../stickerAccess";
import { DiscordService, NativeEvents } from "@/platform/native";
import type { UploadedAttachment } from "@/platform/types";
import { on, onDispatch } from "../dispatcher";
import { getLocale, subscribeLocale } from "@/i18n";
import { createNonce, snowflake } from "@/utils/snowflake";
import { showPendingCommand } from "./commandMessage";
import { api, DiscordAPIError, requestInSession } from "./messages";

const searched = new Map<string, number>();
let searchTimer: number | undefined;

export function searchGuildMembers(guildId: string | readonly string[], query: string, limit = 10): void {
  const guilds = typeof guildId === "string" ? [guildId] : guildId;
  const key = `${typeof guildId === "string" ? guildId : ""}:${query}`;
  const at = searched.get(key);
  if (at != null && Date.now() - at < 60_000) return;
  clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    searched.set(key, Date.now());
    DiscordService.gatewaySend(8, { guild_id: guilds, query: query.toLocaleLowerCase(), limit, presences: true }).catch((err: unknown) =>
      console.error("[composer] member search failed", err),
    );
  }, 200);
}

interface CommandName {
  name: string;
  name_default?: string | null;
  name_localized?: string | null;
}

interface CommandLabel extends CommandName {
  description: string;
  description_default?: string | null;
  description_localized?: string | null;
}

export interface CommandOption extends CommandLabel {
  type: number;
  required?: boolean;
  autocomplete?: boolean;
  min_length?: number;
  max_length?: number;
  min_value?: number;
  max_value?: number;
  channel_types?: number[];
  file_types?: string[] | null;
  choices?: (CommandName & { value: string | number })[];
  options?: CommandOption[];
}

export interface ApplicationCommand extends CommandLabel {
  id: string;
  application_id: string;
  version: string;
  type: number;
  guild_id?: string;
  contexts?: number[];
  integration_types?: number[];
  dm_permission?: boolean;
  nsfw?: boolean;
  handler?: number;
  default_member_permissions?: string | null;
  permissions?: {
    user?: boolean | null;
    roles?: Record<string, boolean> | null;
    channels?: Record<string, boolean> | null;
  } | null;
  global_popularity_rank?: number;
  options?: CommandOption[];
}

export interface CommandIndex {
  applications: {
    id: string;
    name: string;
    icon: string | null;
    bot_id?: string;
    bot?: { id: string; username?: string } | null;
    description?: string;
    flags?: number;
    flags_new?: number | string;
    embedded_surfaces?: number[] | null;
    content_classification?: EmbeddedActivityApplication["content_classification"] | null;
    integration_types_config?: EmbeddedActivityApplication["integration_types_config"];
    permissions?: ApplicationCommand["permissions"];
  }[];
  application_commands: ApplicationCommand[];
  version?: string;
}

function normalizeName(item: CommandName) {
  if (item.name_default != null && item.name_default !== item.name) {
    item.name_localized = item.name;
    item.name = item.name_default;
  }
}

function normalizeCommand(item: ApplicationCommand | CommandOption) {
  normalizeName(item);
  if (item.description_default != null && item.description_default !== item.description) {
    item.description_localized = item.description;
    item.description = item.description_default;
  }
  if ("choices" in item) item.choices?.forEach(normalizeName);
  item.options?.forEach(normalizeCommand);
}

const indexCache = new Map<string, Promise<CommandIndex>>();
const commandApps = new Map<string, CommandIndex["applications"][number]>();
export const useCommandRevision = create(() => 0);
const userIndex = "/users/@me/application-command-index";

export function invalidateCommandIndexes() {
  indexCache.clear();
  useCommandRevision.setState((version) => version + 1, true);
}

on(["GUILD_APPLICATION_COMMAND_INDEX_UPDATE", "GUILD_INTEGRATIONS_UPDATE", "USER_APPLICATION_UPDATE", "USER_APPLICATION_REMOVE",
  "APPLICATION_COMMAND_INDEX_APPLICATION_STALE", "APPLICATION_COMMAND_PERMISSIONS_UPDATE", "OAUTH2_TOKEN_CREATE",
  "OAUTH2_TOKEN_DELETE", "INTEGRATION_CREATE", "INTEGRATION_UPDATE", "INTEGRATION_DELETE"], invalidateCommandIndexes);

let sessionEpoch = 0;
let unsubscribe: (() => void) | undefined;

function resetCommands() {
  sessionEpoch++;
  packs = undefined;
  indexStickerPacks();
  invalidateCommandIndexes();
  commandApps.clear();
  searched.clear();
  clearTimeout(searchTimer);
  unsubscribe?.();
  unsubscribe = undefined;
}

on(["READY", "LOGOUT", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], resetCommands);

export function fetchCommandIndex(channel: Channel): Promise<CommandIndex> {
  return channel.guild_id != null ? fetchGuildCommandIndex(channel.guild_id) : commandIndex(`/channels/${channel.id}/application-command-index`);
}

export function fetchGuildCommandIndex(guildId: string) {
  return commandIndex(`/guilds/${guildId}/application-command-index`);
}

export function fetchUserCommandIndex() { return commandIndex(userIndex); }

export function fetchAppCommandIndex(applicationId: string) {
  if (!snowflake(applicationId)) throw new Error("Invalid application ID");
  return commandIndex(`/applications/${applicationId}/application-command-index`);
}

function commandIndex(path: string) {
  if (!unsubscribe) {
    const offLocale = subscribeLocale(invalidateCommandIndexes);
    const offConnection = NativeEvents.onConnection(({ state }) => {
      if (state === "logged-out") resetCommands();
    });
    unsubscribe = () => { offConnection(); offLocale(); };
  }
  const hit = indexCache.get(path);
  if (hit) return hit;
  const revision = useCommandRevision.getState();
  const request = load().catch((err: unknown) => {
    if (indexCache.get(path) === request) indexCache.delete(path);
    throw err;
  });
  indexCache.set(path, request);
  return request;

  async function load(): Promise<CommandIndex> {
    for (let attempt = 1; ; attempt++) {
      if (revision !== useCommandRevision.getState()) throw new DOMException("Command index changed", "AbortError");
      let delay: number;
      try {
        const { status, body } = await requestInSession<CommandIndex>("GET", path);
        if (revision !== useCommandRevision.getState()) throw new DOMException("Command index changed", "AbortError");
        if (status !== 202) {
          body.application_commands.forEach(normalizeCommand);
          body.applications?.forEach((app) => commandApps.set(app.id, app));
          return body;
        }
        if (attempt === 3) throw new Error("Command index is not ready");
        delay = 5000;
      } catch (error) {
        if (attempt === 3 || !(error instanceof DiscordAPIError) || error.status !== 429 || !error.body.retry_after) throw error;
        delay = error.body.retry_after * 1000;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

export type CommandOptionValue =
  | { type: number; name: string; value: string | number | boolean; focused?: boolean }
  | { type: number; name: string; options: CommandOptionValue[] };

interface CommandExtras {
  attachments?: UploadedAttachment[];
  targetId?: string;
}

export async function executeCommand(channel: Channel, command: ApplicationCommand, options: CommandOptionValue[], extras: CommandExtras = {},
  available?: () => boolean, retryable = available): Promise<void> {
  const epoch = sessionEpoch;
  const sessionId = await DiscordService.sessionId();
  if (!sessionId || epoch !== sessionEpoch) throw new Error("Gateway session unavailable");
  if (available && !available()) throw new DOMException("Command no longer available", "AbortError");
  const nonce = createNonce();
  const settle = showPendingCommand({
    nonce, channelId: channel.id, command, application: commandApps.get(command.application_id),
    retry: () => executeCommand(channel, command, options, extras, retryable),
  });
  await api("POST", "/interactions", {
    type: 2,
    application_id: command.application_id,
    guild_id: channel.guild_id,
    channel_id: channel.id,
    session_id: sessionId,
    data: {
      version: command.version,
      id: command.id,
      guild_id: command.guild_id,
      name: command.name,
      type: command.type,
      options,
      application_command: command,
      attachments: extras.attachments,
      ...extras.targetId ? { target_id: extras.targetId } : {},
    },
    nonce,
    analytics_location: "slash_ui",
  }).catch((error: unknown) => {
    settle();
    throw error;
  });
}

interface Suggested { name: string; name_localized?: string | null; value: string | number }

export async function autocompleteCommand(channel: Channel, command: ApplicationCommand, options: CommandOptionValue[], available?: () => boolean) {
  const epoch = sessionEpoch;
  const sessionId = await DiscordService.sessionId();
  if (!sessionId || epoch !== sessionEpoch || (available && !available())) throw new DOMException("Command no longer available", "AbortError");
  const nonce = createNonce();
  return new Promise<{ name: string; value: string | number }[]>((resolve, reject) => {
    const off = onDispatch(({ t: type, d }) => {
      if (type !== "APPLICATION_COMMAND_AUTOCOMPLETE_RESPONSE" && type !== "INTERACTION_FAILURE") return;
      const event = d as { nonce?: string; choices?: Suggested[] };
      if (event.nonce !== nonce) return;
      finish();
      if (type === "INTERACTION_FAILURE") reject(new Error("Autocomplete failed"));
      else resolve((event.choices ?? []).map((choice) => ({ name: choice.name_localized ?? choice.name, value: choice.value })));
    });
    const timer = setTimeout(fail, 15_000);
    function finish() { off(); clearTimeout(timer); }
    function fail() { finish(); reject(new Error("Autocomplete failed")); }
    api("POST", "/interactions", {
      type: 4, application_id: command.application_id, guild_id: channel.guild_id, channel_id: channel.id, session_id: sessionId, nonce,
      data: { version: command.version, id: command.id, guild_id: command.guild_id, name: command.name, type: command.type, options, application_command: command },
    }).catch(fail);
  });
}

export interface GifResult {
  id: string;
  url: string;
  src: string;
  gif_src: string;
  width: number;
  height: number;
}

export interface GifCategory {
  name: string;
  src: string;
}

const MEDIA_FORMAT = "webm";

export const fetchGifCategories = () =>
  api<{ categories: GifCategory[]; gifs: GifResult[] }>("GET", "/gifs/trending", undefined, { locale: [getLocale()], media_format: [MEDIA_FORMAT] });

export const searchGifs = (q: string, limit = 50, mediaFormat = MEDIA_FORMAT) =>
  api<GifResult[]>("GET", "/gifs/search", undefined, { q: [q], media_format: [mediaFormat], locale: [getLocale()], limit: [String(limit)] });

export const fetchTrendingGifs = (limit = 50) =>
  api<GifResult[]>("GET", "/gifs/trending-gifs", undefined, { media_format: [MEDIA_FORMAT], locale: [getLocale()], limit: [String(limit)] });

export const suggestGifs = (q: string) => api<string[]>("GET", "/gifs/suggest", undefined, { q: [q], limit: ["5"], locale: [getLocale()] });

export const selectGif = (id: string, q: string) => api("POST", "/gifs/select", { id, q });

export interface StickerPack {
  id: string;
  name: string;
  stickers: Sticker[];
  banner_asset_id?: string;
  cover_sticker_id?: string;
}

let packs: { locale: string; expires: number; request: Promise<StickerPack[]>; complete?: boolean } | undefined;

export function stickerCatalogComplete() {
  return packs?.complete === true && packs.locale === getLocale() && packs.expires > Date.now();
}

export function readStickerPack(pack: StickerPack | null): StickerPack | null {
  if (!pack || !snowflake(pack.id) || typeof pack.name !== "string" || !pack.name.trim() || !Array.isArray(pack.stickers)) return null;
  const seen = new Set<string>();
  const stickers = pack.stickers.filter((item) => {
    if (!validSticker(item) || item.type !== 1 || item.pack_id !== pack.id || item.guild_id != null ||
        typeof item.tags !== "string" || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  return { ...pack, stickers };
}

export function fetchStickerPacks(): Promise<StickerPack[]> {
  const locale = getLocale();
  if (packs?.locale === locale && packs.expires > Date.now()) return packs.request;
  const request: Promise<StickerPack[]> = api<{ sticker_packs: StickerPack[] }>("GET", "/sticker-packs", undefined, { locale: [locale] })
    .then(({ sticker_packs }) => {
      if (packs?.request !== request || getLocale() !== locale) throw new DOMException("Sticker catalog changed", "AbortError");
      const catalog: StickerPack[] = [];
      const ids = new Set<string>();
      const seen = new Set<string>();
      let complete = true;
      for (const raw of sticker_packs) {
        const pack = readStickerPack(raw);
        if (!pack || ids.has(pack.id) || pack.stickers.some((item) => seen.has(item.id))) {
          complete = false;
          continue;
        }
        if (raw.stickers.length !== pack.stickers.length) complete = false;
        ids.add(pack.id);
        for (const item of pack.stickers) seen.add(item.id);
        catalog.push(pack);
      }
      indexStickerPacks(catalog);
      packs.complete = complete;
      packs.expires = Date.now() + 3_600_000;
      return catalog;
    })
    .catch((err: unknown) => {
      if (packs?.request === request) packs = undefined;
      throw err;
    });
  packs = { locale, expires: Infinity, request };
  return request;
}
