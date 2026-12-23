import { eligibleGameId } from "@/discord/gameSuggestions";
import { snowflake } from "@/utils/snowflake";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import type { PrivatePanelSession } from "./privatePanelSession";
import { canEditServerProfile } from "./serverEditor";
import {
  profileBody, publicProfile, readServerProfile, validProfileColor, validProfileGames, validProfileMedia, validProfileName, validProfileTraits,
  type ProfileDraft, type ServerProfile,
} from "./serverProfileData";

function profilePath(id: string) {
  if (!snowflake(id)) throw new Error("Invalid guild");
  return `/guilds/${id}/profile`;
}

export async function loadServerProfile(session: PrivatePanelSession, id: string) {
  const profile = await session.request<ServerProfile>("GET", profilePath(id));
  session.assertCurrent();
  return readServerProfile(id, profile);
}

export async function saveServerProfile(session: PrivatePanelSession, profile: ServerProfile, draft: ProfileDraft) {
  const { id } = profile;
  const original = getGuild(id);
  const body = profileBody(draft);
  if (!validProfileName(body.name) || body.description.length > 300 || !validProfileColor(body.brand_color_primary) ||
    !validProfileGames(body.game_application_ids) || !validProfileTraits(body.traits) ||
    !validProfileMedia(body.icon, profile.icon_hash) || !validProfileMedia(body.custom_banner, profile.custom_banner_hash) ||
    body.visibility !== profile.visibility && body.visibility !== 2 && body.visibility !== (profile.visibility === 3 ? 3 : 1)) {
    throw new Error("Invalid profile fields");
  }
  function assertEditable() {
    session.assertCurrent();
    const guild = getGuild(id);
    if (!guild || !canEditServerProfile(id) ||
      guild.features.includes("DISCOVERABLE") && !publicProfile(body.visibility) ||
      body.custom_banner && body.custom_banner !== profile.custom_banner_hash && !guild.features.includes("DISCOVERABLE")) {
      throw new Error("Profile editing unavailable");
    }
  }
  assertEditable();
  const response = await session.request<ServerProfile>("PATCH", profilePath(id), body, undefined, assertEditable);
  assertEditable();
  const saved = readServerProfile(id, response);
  if (body.icon && !saved.icon_hash || body.custom_banner && !saved.custom_banner_hash ||
    body.traits.length && !response.traits || body.game_application_ids.length && !response.game_application_ids ||
    body.description && response.description == null || body.brand_color_primary && !saved.brand_color_primary) {
    throw new Error("Incomplete profile response");
  }
  const current = getGuild(id);
  if (!current || !original) throw new Error("Guild unavailable");
  const update: { id: string; name?: string; icon?: string | null; description?: string | null } = { id };
  if (current.name === original.name && current.name !== saved.name) update.name = saved.name;
  if (current.icon === original.icon && current.icon !== saved.icon_hash) update.icon = saved.icon_hash ?? null;
  if (current.description === original.description && current.description !== saved.description) update.description = saved.description ?? null;
  if (Object.keys(update).length > 1) emit("GUILD_UPDATE", update);
  return saved;
}

interface TopGame { game_application_id: string; activity_score: number }

export async function serverTopGames(session: PrivatePanelSession, id: string) {
  if (!snowflake(id)) throw new Error("Invalid guild");
  const { top_games } = await session.request<{ top_games: TopGame[] }>("GET", `/guilds/${id}/top-games`);
  session.assertCurrent();
  const ranked = top_games.filter((game) => eligibleGameId(game.game_application_id) && Number.isFinite(game.activity_score));
  ranked.sort((a, b) => b.activity_score - a.activity_score);
  return [...new Set(ranked.map((game) => game.game_application_id))];
}
