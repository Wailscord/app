import type { WelcomeChannel, WelcomeScreen } from "@/stores/serverWelcome";
import { hasPermission, Permissions } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { E } from "../fixtures/emoji";
import { G, type GuildFixture } from "../fixtures/guilds";
import { channelPermissions } from "../permissions";
import type { MockState } from "../state";
import { fail, isRecord, ok, type Handler, type Route } from "./core";
import { managedGuild } from "./serverAccess";

const mode = new URLSearchParams(globalThis.location?.search).get("serverWelcome");
const screens = new WeakMap<MockState, Map<string, WelcomeScreen>>();
const enabled = "WELCOME_SCREEN_ENABLED";
const empty: WelcomeScreen = { description: null, welcome_channels: [] };

function initialScreen(guild: GuildFixture): WelcomeScreen {
  const { ch } = guild;
  if (mode !== "1" && mode !== "error" && mode !== "disabled") return empty;
  if (guild === G.lounge) return {
    description: guild.properties.description ?? null,
    welcome_channels: [
      { channel_id: ch.rules, description: "Read the rules", emoji_id: null, emoji_name: null },
      { channel_id: ch.general, description: "Introduce yourself", emoji_id: null, emoji_name: E.wave },
      { channel_id: ch.announcements, description: "Get release updates", emoji_id: guild.emojis[0]?.id, emoji_name: guild.emojis[0]?.name },
    ],
  };
  if (guild === G.homelab) return {
    description: "Share your home server projects.",
    welcome_channels: [
      { channel_id: ch.general, description: "Meet the group", emoji_id: null, emoji_name: E.wave },
      { channel_id: ch.hardware, description: "Show us your build", emoji_id: null, emoji_name: E.tools },
      { channel_id: ch.networking, description: "Ask a networking question", emoji_id: null, emoji_name: null },
    ],
  };
  return empty;
}

const welcomeScreen: Handler = ({ method, params: [id], body }, state) => {
  const guild = managedGuild(id);
  const features = guild?.properties.features;
  if (!guild || !features?.includes("COMMUNITY") || features.includes("GUILD_SERVER_GUIDE")) return fail(403, 50013, "Missing Permissions");
  let saved = screens.get(state);
  if (!saved) screens.set(state, saved = new Map());
  const current = saved.get(id) ?? initialScreen(guild);
  if (method === "GET") return mode === "loadError" ? fail(500, 0, "Could not load Welcome Screen") : ok(current);
  if (mode === "error") return fail(400, 50035, "Invalid welcome channels");
  const invalid = () => fail(400, 50035, "Invalid Welcome Screen");
  if (!current.welcome_channels.length || Object.keys(body).some((field) => !["description", "welcome_channels", "enabled"].includes(field)) ||
    body.welcome_channels === undefined && body.enabled !== false ||
    body.description !== undefined && body.description !== (current.description ?? "") ||
    body.enabled !== undefined && body.enabled !== false && !(body.enabled === true && features.includes(enabled))) return invalid();
  let next = current;
  if (body.welcome_channels !== undefined) {
    if (!Array.isArray(body.welcome_channels)) return invalid();
    const remaining = new Set(current.welcome_channels);
    const permissions = channelPermissions(state);
    const channels: WelcomeChannel[] = [];
    for (const row of body.welcome_channels) {
      if (!isRecord(row)) return invalid();
      const entry = current.welcome_channels.find((item) => item.channel_id === row.channel_id);
      if (!entry || !remaining.delete(entry) || row.description !== entry.description || row.emoji_id !== entry.emoji_id || row.emoji_name !== entry.emoji_name) return invalid();
      const channel = state.channels.get(entry.channel_id);
      if (channel?.guild_id !== id || !hasPermission(permissions(channel, undefined, ""), Permissions.VIEW_CHANNEL)) return invalid();
      channels.push(entry);
    }
    if (!channels.length && features.includes(enabled) && body.enabled !== false) return invalid();
    next = { ...current, welcome_channels: channels };
  }
  saved.set(id, next);
  if (body.enabled === false && features.includes(enabled)) {
    guild.properties.features = features.filter((feature) => feature !== enabled);
    dispatch("GUILD_UPDATE", { id, features: guild.properties.features });
  }
  return ok(next);
};

const pattern = /^\/guilds\/(\d+)\/welcome-screen$/;
export const serverWelcomeRoutes: Route[] = [
  { method: "GET", pattern, handler: welcomeScreen },
  { method: "PATCH", pattern, handler: welcomeScreen },
];
