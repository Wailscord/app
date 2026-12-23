import type { Emoji } from "@/discord/types";
import { SUBSCRIBER_EMOJI_LIMIT, subscriberEmojis, validSubscriberRoles } from "@/stores/actions/serverCreatorEmojiPolicy";
import type { MockState } from "../state";
import { expressionPermissions } from "../permissions";
import { dispatch } from "../emitter";
import { G, GUILDS } from "../fixtures/guilds";
import { ME, U } from "../fixtures/users";
import { sf } from "../util";
import { fail, noContent, notFound, ok, type Req, type Route } from "./core";
import { canEditCreator } from "./serverCreator";

const images = new Map<string, string>();
let sequence = 0;

export function mockEmojiImage(id: string) {
  return images.get(id);
}

export function clearEmojiImages(emojis: Emoji[]) {
  for (const emoji of emojis) if (emoji.id) images.delete(emoji.id);
}

function labEmoji(name: string, artwork: string, fields: Partial<Emoji>) {
  const id = sf(Date.UTC(2022, 1, 1), ++sequence);
  images.set(id, `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${artwork}</svg>`)}`);
  return { id, name, require_colons: true, managed: false, available: true, animated: false, roles: [], ...fields };
}

G.homelab.emojis = [
  labEmoji("terminal", '<rect x="2" y="7" width="60" height="50" rx="8" fill="#252738" stroke="#9da7ff" stroke-width="4"/><path d="m14 21 11 11-11 11m17 0h16" fill="none" stroke="#66efac" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>', { user: U.kai }),
  labEmoji("online", '<circle cx="32" cy="32" r="29" fill="#23a55a"/><path d="m16 33 11 11 21-24" stroke="white" stroke-width="8" stroke-linejoin="round" stroke-linecap="round" fill="none"/>', { user: U.otto, roles: [G.homelab.role.Staff] }),
  labEmoji("alert", '<path d="M26 8Q32-3 38 8L62 50Q65 59 55 59H9Q-1 59 2 50Z" fill="#ffc249"/><path d="M32 21v13m0 12v1" stroke="#643719" stroke-linecap="round" stroke-width="8"/>', { user: U.warden, managed: true }),
];

const denied = () => fail(403, 50013, "Missing Permissions");
const invalid = () => fail(400, 50035, "Invalid emoji");

function handle({ method, params: [guildId, emojiId], body }: Req, state: MockState) {
  const guild = GUILDS.find((g) => g.id === guildId);
  if (!guild) return notFound("Guild");
  const { create, manage } = expressionPermissions(guild);
  if (!create && !manage) return denied();
  const { emojis } = guild;
  if (method === "GET") return ok(emojis);
  const publish = () => dispatch("GUILD_EMOJIS_UPDATE", { guild_id: guildId, emojis });
  const { name, image, roles } = body;
  const index = emojiId ? emojis.findIndex((e) => e.id === emojiId) : -1;
  const previous = emojis[index];
  if (method !== "DELETE" && (method === "POST" || name !== undefined || roles === undefined) &&
    (typeof name !== "string" || !/^\w{2,32}$/.test(name))) return invalid();
  if (roles !== undefined && (!Array.isArray(roles) || roles.some((id) => !guild.roles.some((r) => r.id === id)))) return invalid();
  const subscriptionRole = (id: string) => guild.roles.some((role) => role.id === id && role.tags?.subscription_listing_id != null);
  const premium = previous?.roles?.some(subscriptionRole);
  if (premium || roles?.some(subscriptionRole)) {
    const { features } = guild.properties;
    if (!canEditCreator(state, guildId) || !features.includes("ROLE_SUBSCRIPTIONS_ENABLED")) return denied();
    if (roles && !validSubscriberRoles(guild.roles, state.roleSubscriptions.catalogs.get(guildId)?.groups ?? [], roles)) return invalid();
    if (!premium && subscriberEmojis({ features, roles: guild.roles, emojis }).length >= SUBSCRIBER_EMOJI_LIMIT) {
      return fail(400, 30008, "Maximum number of emoji reached");
    }
  }
  if (method === "POST") {
    if (!create) return denied();
    if (typeof image !== "string" || !/^data:image\/(png|jpeg|gif|webp|avif);base64,/.test(image)) return invalid();
    const id = sf(Date.now(), ++sequence);
    const { username, discriminator, global_name, avatar } = ME;
    const user = { id: ME.id, username, discriminator, global_name, avatar };
    const emoji: Emoji = { id, name: String(name), user, roles: roles ?? [], require_colons: true, managed: false,
      animated: image.startsWith("data:image/gif;"), available: true };
    images.set(id, image);
    emojis.push(emoji);
    publish();
    return ok(emoji, 201);
  }
  if (!previous) return fail(404, 10014, "Unknown Emoji");
  if (previous.managed || (!manage && previous.user?.id !== ME.id)) return denied();
  if (method === "DELETE") {
    emojis.splice(index, 1);
    images.delete(emojiId);
    publish();
    return noContent();
  }
  emojis[index] = { ...previous, name: typeof name === "string" ? name : previous.name, roles: roles ?? previous.roles };
  publish();
  return ok(emojis[index]);
}

export const guildEmojiRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/emojis$/, handler: handle },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/emojis$/, handler: handle },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/emojis\/(\d+)$/, handler: handle },
  { method: "DELETE", pattern: /^\/guilds\/(\d+)\/emojis\/(\d+)$/, handler: handle },
];
