import type { Activity, ClientStatus, PresenceStatus } from "@/discord/types";
import { HOUR, MINUTE, NOW, hash, rng } from "../util";
import { cloudPlay, gameInvite, liveOrbit, orbitApp } from "./channelActivity";
import { gameCommerceApplication } from "./gameCommerce";
import { E } from "./emoji";
import { CROWD, ME, projectBots, U, type UserKey } from "./users";

export interface PresenceFixture {
  user_id: string;
  status: PresenceStatus;
  client_status: ClientStatus;
  activities: Activity[];
  broadcast?: null;
}

const custom = (state: string, emoji?: string): Activity => ({
  id: "custom",
  name: "Custom Status",
  type: 4,
  state,
  emoji: emoji != null ? { id: null, name: emoji } : null,
  created_at: NOW - 3 * HOUR,
});

const game = (name: string, applicationId: string, startedMinutesAgo: number, extra: Partial<Activity> = {}): Activity => ({
  id: applicationId.slice(-8),
  name,
  type: 0,
  application_id: applicationId,
  created_at: NOW - startedMinutesAgo * MINUTE,
  timestamps: { start: NOW - startedMinutesAgo * MINUTE },
  ...extra,
});

const spotify = (userId: string): Activity => ({
  id: "spotify:1",
  name: "Spotify",
  type: 2,
  flags: 48,
  created_at: NOW - 2 * MINUTE,
  timestamps: { start: NOW - 2 * MINUTE, end: NOW + 6 * MINUTE },
  sync_id: "6kkwzB6hXLIONkEk9JciA6",
  session_id: "4b5f0a2f6c1e4a8b9d3c2e1f0a9b8c7d",
  party: { id: `spotify:${userId}` },
  details: "Weightless",
  state: "Marconi Union",
  assets: { large_image: "spotify:ab67616d0000b273a2a0b9e2b0c28f2b7bd5d4e8", large_text: "Weightless (Ambient Transmission Vol. 2)" },
  metadata: { album_id: "0QHz0r3G8iJ3Mp3cQwG4Fx", artist_ids: ["5sgM5gGq4pS7Bf4WUk4nPh"] },
});

const named: Partial<Record<UserKey, Omit<PresenceFixture, "user_id">>> = {
  nova: { status: "online", client_status: { desktop: "online" }, activities: [custom("shipping 0.4 this week", E.rocket), game("Visual Studio Code", "383226320970055681", 95, { details: "Editing gateway.go", state: "Workspace: wailscord" })] },
  milo: { status: "idle", client_status: { desktop: "idle" }, activities: [custom("brb, coffee", E.coffee)] },
  ada: { status: "dnd", client_status: { desktop: "dnd", mobile: "dnd" }, activities: [custom("focus mode")] },
  juno: { status: "online", client_status: { desktop: "online" }, activities: [game("Celeste", "412349175045914625", 42, { details: "Chapter 7: The Summit", state: "B-Side" })] },
  kai: {
    status: "online",
    client_status: { desktop: "online" },
    activities: [
      {
        id: "a1b2c3d4",
        name: "Twitch",
        type: 1,
        url: "https://www.twitch.tv/kai_dev",
        details: "Building a Discord client, live",
        state: "Software and Game Development",
        created_at: NOW - 70 * MINUTE,
        assets: { large_image: "twitch:kai_dev" },
      },
    ],
  },
  lena: { status: "online", client_status: { desktop: "online" }, activities: [spotify(U.lena.id)] },
  rhea: { status: "online", client_status: { web: "online" }, activities: [custom("commissions open!", E.sparkles)] },
  sol: { status: "online", client_status: { mobile: "online" }, activities: [] },
  taro: { status: "idle", client_status: { desktop: "idle" }, activities: [game("Super Mario 64", "777000000000000064", 180)] },
  vex: { status: "dnd", client_status: { desktop: "dnd" }, activities: [{ id: "c0mp", name: "Speedrun Weekly", type: 5, created_at: NOW - 30 * MINUTE }] },
  yuki: { status: "online", client_status: { mobile: "online", desktop: "idle" }, activities: [custom("drawing")] },
  cleo: { status: "online", client_status: { desktop: "online" }, activities: [{ id: "w4tch", name: "YouTube", type: 3, details: "Lo-fi hip hop radio", created_at: NOW - 15 * MINUTE }] },
  gus: { status: "idle", client_status: { mobile: "idle" }, activities: [] },
  iris: { status: "online", client_status: { desktop: "online" }, activities: [] },
  emi: { status: "online", client_status: { desktop: "online" }, activities: [] },
  pingu: { status: "online", client_status: { web: "online" }, activities: [{ id: "b0t", name: "/help", type: 0, created_at: NOW - 20 * HOUR }] },
  warden: { status: "online", client_status: { web: "online" }, activities: [{ id: "w4rd", name: "over 8 servers", type: 3, created_at: NOW - 20 * HOUR }] },
};

const activityButtons = new URLSearchParams(globalThis.location?.search).get("activityButtons");

export const PRESENCES: Map<string, PresenceFixture> = (() => {
  const out = new Map<string, PresenceFixture>();
  if (gameInvite && !gameInvite.startsWith("request") && named.nova) {
    const source = gameInvite === "room" ? orbitApp : gameCommerceApplication;
    const flags = gameInvite === "room" ? 256 : gameInvite === "ask" || gameInvite === "ask-fail" ? 2 | 2048 :
      gameInvite === "join" || gameInvite === "join-fail" ? 2 | 64 : gameInvite === "missing" || gameInvite === "invite-join" ? 2 : 0;
    const watch = gameInvite === "watch" || gameInvite === "watch-expired";
    named.nova.activities = [game(source.name, source.id, 8, { details: watch ? "Moon landing" : "Growing moonberries", type: watch ? 3 : 0, flags: watch ? 16 : flags,
      session_id: hash(`orbit:${U.nova.id}`), party: { id: "moon-party", size: gameInvite === "room" ? [7, 8] : [2, 4] } })];
  } else if (activityButtons && named.nova) {
    const source = activityButtons === "watch" ? { name: "Crunchyroll", id: "981509069309354054" } : gameCommerceApplication;
    named.nova.activities = [game(source.name, source.id, 8, {
      session_id: "moon-demo", buttons: activityButtons === "watch" ? ["Play"] : ["View status", "Read guide"],
      metadata: activityButtons === "inline" ? { button_urls: ["https://example.invalid/status", "https://example.invalid/guide"] } : undefined,
    })];
  } else if (cloudPlay && named.nova) {
    const source = cloudPlay === "direct" ? orbitApp : gameCommerceApplication;
    named.nova.activities = [game(source.name, source.id, 8, { details: "Growing moonberries" })];
  } else if (liveOrbit) named.nova?.activities.push(game(orbitApp.name, orbitApp.id, 8, { details: "Growing moonberries" }));
  for (const [key, p] of Object.entries(named)) out.set(U[key as UserKey].id, { user_id: U[key as UserKey].id, ...p });
  for (const bot of projectBots) out.set(bot.id, { user_id: bot.id, status: "online", client_status: { web: "online" }, activities: [] });
  const r = rng(0xb0b);
  for (const u of CROWD) {
    const x = r();
    const status: PresenceStatus | null = x < 0.3 ? "online" : x < 0.38 ? "idle" : x < 0.42 ? "dnd" : null;
    if (status == null) continue;
    const mobile = r() < 0.2;
    const activities = r() < 0.15 ? [game("Minecraft", "356875570916753438", Math.floor(r() * 200))] : [];
    out.set(u.id, { user_id: u.id, status, client_status: mobile ? { mobile: status } : { desktop: status }, activities });
  }
  return out;
})();

export const MY_STATUS: PresenceStatus = "online";
export const MY_ACTIVITIES: Activity[] = [custom("Building Wailscord", E.tools)];
if (new URLSearchParams(globalThis.location?.search).has("spotifyHost")) MY_ACTIVITIES.push(spotify(ME.id));
if (gameInvite === "watch") MY_ACTIVITIES.push(game(gameCommerceApplication.name, gameCommerceApplication.id, 8,
  { type: 3, flags: 16, details: "Mountain film", session_id: "watch-preview", party: { id: "summit" } }));
if (gameInvite?.startsWith("request") || gameInvite === "outgoing") {
  MY_ACTIVITIES.push(game(gameCommerceApplication.name, gameCommerceApplication.id, 8, {
    flags: 2, party: { id: "moon-party", size: gameInvite === "request-full" ? [4, 4] : [1, 4] },
  }));
}
