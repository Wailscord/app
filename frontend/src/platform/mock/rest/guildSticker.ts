import type { Sticker } from "@/discord/types";
import { stickerFormatFor, stickerLimits } from "@/utils/stickers";
import { dispatch } from "../emitter";
import { E } from "../fixtures/emoji";
import { G, GUILDS } from "../fixtures/guilds";
import { ME, U } from "../fixtures/users";
import { expressionPermissions } from "../permissions";
import { sf } from "../util";
import { fail, isRecord, noContent, notFound, ok, type Req, type Route } from "./core";

const images = new Map<string, string>();
let sequence = 0;

export function mockStickerImage(id: string) {
  return images.get(id);
}

export function clearStickerImages(stickers: Sticker[]) {
  for (const sticker of stickers) images.delete(sticker.id);
}

const labId = sf(Date.UTC(2022, 1, 2), 1);
G.homelab.stickers.push({
  id: labId, guild_id: G.homelab.id, name: "All systems go", tags: E.check,
  description: "A smiling server with green status lights", type: 2, format_type: 1, available: true, user: U.kai,
});
images.set(labId, `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
  <rect x="12" y="18" width="136" height="124" rx="20" fill="#252738" stroke="#9da7ff" stroke-width="8"/>
  <path d="M32 52h96M32 80h96" stroke="#101222" stroke-width="20" stroke-linecap="round"/>
  <path d="M35 52h6m-6 28h6M61 108q19 24 38 0" fill="none" stroke="#66efac" stroke-width="8" stroke-linecap="round"/>
</svg>`)}`);

const stickerTag = /^(?:[1-9]\d{0,19}|[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D\u{E0020}-\u{E007F}]+|[#*0-9]\uFE0F?\u20E3)$/u;
const denied = () => fail(403, 50013, "Missing Permissions");
const invalid = () => fail(400, 50035, "Invalid sticker");

function handle({ method, params: [guildId, stickerId], body }: Req) {
  const guild = GUILDS.find((g) => g.id === guildId);
  if (!guild) return notFound("Guild");
  const { create, manage } = expressionPermissions(guild);
  if (!create && !manage) return denied();
  const { stickers } = guild;
  if (method === "GET" && !stickerId) return ok(stickers);
  const index = stickerId ? stickers.findIndex((s) => s.id === stickerId) : -1;
  const current = stickers[index];
  if (stickerId && !current) return fail(404, 10060, "Unknown Sticker");
  if (method === "GET") return ok(current);
  if (method === "POST" && !create) return denied();
  if (current && !manage && (current.user?.id ?? current.user_id) !== ME.id) return denied();
  const publish = () => dispatch("GUILD_STICKERS_UPDATE", { guild_id: guildId, stickers });
  if (method === "DELETE") {
    stickers.splice(index, 1);
    images.delete(stickerId);
    publish();
    return noContent();
  }
  const { name = current?.name, tags = current?.tags, description = current?.description ?? "" } = body;
  if (typeof name !== "string" || name.trim().length < 2 || name.length > 30 ||
      typeof tags !== "string" || !stickerTag.test(tags) ||
      (description !== null && (typeof description !== "string" || description.length === 1 || description.length > 100))) return invalid();
  const fields = { name, tags, description: description || null };
  if (method === "PATCH") {
    stickers[index] = { ...current, ...fields };
    publish();
    return ok(stickers[index]);
  }
  const { file } = body;
  const { maxBytes, capacity, allowLottie } = stickerLimits(guild.properties, ME.flags);
  if (stickers.length >= capacity) return fail(400, 30039, "Maximum number of stickers reached");
  if (!isRecord(file) || typeof file.name !== "string" || !file.name || typeof file.contentType !== "string" ||
      typeof file.data !== "string" || !file.data || file.data.length > 4 * Math.ceil(maxBytes / 3)) return invalid();
  const format = stickerFormatFor(file.contentType);
  if (!format || (file.contentType === "application/json" && !allowLottie)) return invalid();
  try {
    const size = atob(file.data).length;
    if (!size || size > maxBytes) return invalid();
  } catch {
    return invalid();
  }
  const id = sf(Date.now(), ++sequence);
  const { username, discriminator, global_name, avatar } = ME;
  const user = { id: ME.id, username, discriminator, global_name, avatar };
  const sticker: Sticker = { ...fields, id, guild_id: guildId, type: 2, format_type: format, available: true, user };
  images.set(id, `data:${file.contentType};base64,${file.data}`);
  stickers.push(sticker);
  publish();
  return ok(sticker, 201);
}

export const guildStickerRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/stickers(?:\/(\d+))?$/, handler: handle },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/stickers$/, handler: handle },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/stickers\/(\d+)$/, handler: handle },
  { method: "DELETE", pattern: /^\/guilds\/(\d+)\/stickers\/(\d+)$/, handler: handle },
];
