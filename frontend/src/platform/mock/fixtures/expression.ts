import type { ApplicationCommand, CommandIndex, GifCategory, GifResult, StickerPack } from "@/stores/actions/composer";
import { Permissions } from "@/utils/permissions";
import { sf } from "../util";
import { GUILDS } from "./guilds";
import { U } from "./users";
import { canViewGuild } from "../permissions";

interface GifFixture extends GifResult {
  tags: string[];
}

const TOPICS = ["cats", "celebrate", "hello", "happy", "dance", "gaming", "thanks", "wow"];
const SIZES: [number, number][] = [[320, 180], [400, 400], [480, 640], [500, 280], [360, 480], [640, 360], [420, 300], [300, 500]];

export const GIFS: GifFixture[] = Array.from({ length: 32 }, (_, i) => {
  const [width, height] = SIZES[i % SIZES.length];
  const topic = TOPICS[i % TOPICS.length];
  const id = String(16000000000000 + i);
  const src = `https://media.tenor.com/mock-${id}/${width}/${height}.gif?width=${width}&height=${height}`;
  const gif_src = `https://media.tenor.com/mock-${id}/original.gif`;
  return { id, url: `https://tenor.com/view/wailscord-${topic}-${id}`, src, gif_src, width, height, tags: [topic, i % 2 === 0 ? "funny" : "reaction"] };
});

export const GIF_CATEGORIES: GifCategory[] = TOPICS.map((name, i) => ({ name: name.replace(/^./, (c) => c.toUpperCase()), src: GIFS[i].src }));

const PACK_BASE = Date.UTC(2025, 0, 1);

const smile = sf(PACK_BASE + 100_000, 1);
export const EMOJI_PACKS = [{ id: sf(PACK_BASE + 100_000, 2), name: "Happy faces", available: true, representative_emoji_id: smile,
  emojis: [{ id: smile, name: "sunny_smile", animated: false, available: true },
    { id: sf(PACK_BASE + 100_000, 3), name: "hidden_smile", animated: false, available: false }] }];

export const STICKER_PACKS: StickerPack[] = ["Wumpus and Friends", "Everyday Reactions"].map((name, p) => {
  const id = sf(PACK_BASE, p + 1);
  return {
    id,
    name,
    banner_asset_id: sf(PACK_BASE + 1000, p + 1),
    stickers: ["Hello", "Celebrate", "Thanks", "Goodnight", "Thinking", "Surprised"].map((sticker, i) => ({
      id: sf(PACK_BASE + 60_000 * (p + 1), i + 1),
      pack_id: id,
      name: sticker,
      description: `${sticker} from ${name}`,
      tags: sticker.toLowerCase(),
      type: 1,
      format_type: 1,
      available: true,
    })),
  };
});

export function findSticker(id: string, guildId?: string) {
  for (const guild of GUILDS) {
    const sticker = guild.stickers.find((s) => s.id === id);
    if (!sticker) continue;
    if (guildId != null && guild.id !== guildId || sticker.guild_id != null && sticker.guild_id !== guild.id) return;
    return canViewGuild(guild) ? sticker : undefined;
  }
  if (guildId != null) return;
  for (const pack of STICKER_PACKS) {
    const sticker = pack.stickers.find((s) => s.id === id);
    if (sticker) return sticker;
  }
}

export function commandIndex(guildId?: string): CommandIndex {
  const base = (i: number, name: string, description: string, options?: ApplicationCommand["options"]): ApplicationCommand => ({
    id: sf(PACK_BASE + 100_000, i),
    application_id: U.pingu.id,
    version: sf(PACK_BASE + 200_000, i),
    type: 1,
    name,
    description,
    guild_id: guildId,
    options,
  });
  return {
    applications: [{ id: U.pingu.id, name: "Pingu", icon: null, bot_id: U.pingu.id }],
    version: "1",
    application_commands: [
      { ...base(1, "ping", "Check the bot's latency"), global_popularity_rank: 1 },
      { ...base(2, "repeat", "Send a message through Pingu", [
        { type: 3, name: "text", name_default: "message", description: "What should Pingu say?", required: true },
        { type: 3, name: "style", name_default: "tone", description: "How should it sound?", choices: [
          { name: "Casual", value: "casual" }, { name: "Formal", value: "formal" }, { name: "Enthusiastic", name_default: "Excited", value: "excited" },
        ] },
        { type: 5, name: "private", description: "Only show the response to you" },
      ]), name_default: "echo" },
      { ...base(3, "tools", "Inspect channel and user information", [
        { type: 2, name: "channel", description: "Channel tools", options: [
          { type: 1, name: "info", description: "Show information about this channel", options: [{ type: 5, name: "detailed", description: "Include extra details" }] },
          { type: 1, name: "history", description: "Read recent channel activity", options: [{ type: 4, name: "limit", description: "Number of messages", required: true, choices: [{ name: "5 messages", value: 5 }, { name: "10 messages", value: 10 }, { name: "25 messages", value: 25 }] }] },
        ] },
        { type: 1, name: "profile", description: "Show a user's profile", options: [{ type: 6, name: "user", description: "Who to inspect", required: true }] },
      ]), default_member_permissions: guildId ? String(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY) : undefined },
      { ...base(4, "Translate Message", ""), type: 3 },
      { ...base(5, "Save Quote", ""), type: 3 },
      { ...base(6, "Show Server Stats", ""), type: 2 },
    ],
  };
}
