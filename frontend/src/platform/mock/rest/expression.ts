import { EMOJI_PACKS, GIFS, GIF_CATEGORIES, STICKER_PACKS, commandIndex, findSticker } from "../fixtures/expression";
 import { GUILDS } from "../fixtures/guilds";
 import { U } from "../fixtures/users";
 import { type Req, type Route, fail, noContent, ok, q1 } from "./core";
 import { canViewGuild } from "../permissions";
 import { hasMockApp } from "./guildIntegrations";
 import { applyCommandPermissions } from "./integrationCommands";

function gifs(r: Req) {
  const term = (q1(r, "q") ?? "").toLowerCase().trim();
  const limit = Math.min(100, Math.max(1, Number(q1(r, "limit") ?? 50)));
  return GIFS.filter((g) => term === "" || g.tags.some((tag) => tag.includes(term))).slice(0, limit).map(({ tags: _tags, ...gif }) => gif);
}

const externalGuild = {
  id: "1234567890123456700", name: "Wave Club", icon: null, features: ["DISCOVERABLE"], approximate_presence_count: 42,
  stickers: ["Wave", "Salute", "Peek", "Relax", "Jump", "Laugh", "Cheer", "Sleep"].map((name, i) => ({
    id: `123456789012345670${i + 1}`, guild_id: "1234567890123456700", name, type: 2, format_type: 1, tags: name.toLowerCase(), available: true,
  })),
};

export const expressionRoutes: Route[] = [
  { method: "GET", pattern: /^\/emoji-packs$/, handler: () => ok(EMOJI_PACKS) },
  { method: "GET", pattern: /^\/emojis\/(\d+)\/source$/, handler: ({ params: [id] }) => {
    const pack = EMOJI_PACKS.find((p) => p.available && p.emojis.some((e) => e.available && e.id === id));
    if (pack) return ok({ type: "PACK", pack: new URLSearchParams(globalThis.location?.search).has("emojiPacks")
      ? { id: pack.id, name: pack.name, preview_emojis: pack.emojis.filter((e) => e.available) } : null });
    const guild = GUILDS.find((g) => canViewGuild(g) && g.emojis.some((e) => e.id === id));
    if (!guild) return fail(404, 10014, "Unknown Emoji");
    const { name, icon, features } = guild.properties;
    return ok({ type: "GUILD", guild: { id: guild.id, name, icon, features, emojis: guild.emojis } });
  } },
  { method: "GET", pattern: /^\/gifs\/trending$/, handler: (r) => ok({ categories: GIF_CATEGORIES, gifs: gifs(r).slice(0, 8) }) },
  { method: "GET", pattern: /^\/gifs\/(?:search|trending-gifs)$/, handler: (r) => ok(gifs(r)) },
  { method: "GET", pattern: /^\/gifs\/suggest$/, handler: (r) => {
    const term = q1(r, "q")?.toLowerCase().trim();
    const related = new Set(GIFS.filter((g) => term && g.tags.some((tag) => tag.includes(term))).flatMap((g) => g.tags));
    if (term) related.delete(term);
    return ok(Array.from(related).slice(0, 5));
  } },
  { method: "POST", pattern: /^\/gifs\/select$/, handler: () => noContent() },
  { method: "GET", pattern: /^\/sticker-packs$/, handler: () => ok({ sticker_packs: STICKER_PACKS }) },
  { method: "GET", pattern: /^\/sticker-packs\/(\d+)$/, handler: ({ params: [id] }) => {
    const pack = STICKER_PACKS.find((entry) => entry.id === id);
    return pack ? ok(pack) : fail(404, 10061, "Unknown Sticker Pack");
  } },
  { method: "GET", pattern: /^\/stickers\/(\d+)$/, handler: ({ params: [id] }) => {
    const sticker = findSticker(id) ?? externalGuild.stickers.find((item) => item.id === id);
    if (!sticker) return fail(404, 10060, "Unknown Sticker");
    const { name, type, tags, format_type, available, guild_id } = sticker;
    return ok({ id, name, type, tags, format_type, available, guild_id, pack_id: "pack_id" in sticker ? sticker.pack_id : undefined });
  } },
  { method: "GET", pattern: /^\/stickers\/(\d+)\/guild$/, handler: ({ params: [id] }) => {
    if (externalGuild.stickers.some((item) => item.id === id)) return ok(externalGuild);
    const guild = GUILDS.find((g) => canViewGuild(g) && g.properties.features?.includes("DISCOVERABLE") && g.stickers.some((item) => item.id === id));
    if (!guild) return fail(404, 10060, "Unknown Sticker");
    const { name, icon, features } = guild.properties;
    return ok({ id: guild.id, name, icon, features, stickers: guild.stickers.map(({ id, name, type, format_type, available }) =>
      ({ id, name, type, format_type, available, guild_id: guild.id })) });
  } },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/top-emojis$/, handler: (r) => ok({ items: (GUILDS.find((g) => g.id === r.params[0])?.emojis ?? []).map((e, i) => ({ emoji_id: e.id, emoji_rank: i + 1 })) }) },
   { method: "GET", pattern: /^\/(guilds|channels)\/(\d+)\/application-command-index$/, handler: ({ params: [kind, id] }, state) => {
     if (kind === "channels") return ok(commandIndex(state.guildOf.get(id)?.id));
     if (!hasMockApp(state, id, U.pingu.id)) return ok({ applications: [], application_commands: [], version: "1" });
     const index = commandIndex(id);
     applyCommandPermissions(state, id, index);
     return ok(index);
   } },
];
