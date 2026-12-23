import { api } from "@/stores/actions/messages";
import { getGuilds } from "@/stores/guild";
import { snowflake } from "@/utils/snowflake";

export interface PreviewEmoji {
  id: string;
  name: string;
  animated: boolean;
}

export type EmojiSource =
  | { type: "APPLICATION"; name: string }
  | { type: "GUILD"; id: string; name: string; icon?: string; discoverable: boolean; online?: number; previews: PreviewEmoji[] }
  | { type: "PACK"; pack: { id: string; name: string; previews: PreviewEmoji[] } | null };

function named(value: unknown): value is { id: string; name: string } & Record<string, unknown> {
  return value != null && typeof value === "object" && "id" in value && snowflake(value.id) &&
    "name" in value && typeof value.name === "string" && !!value.name.trim();
}

function previews(items: unknown): PreviewEmoji[] {
  const result: PreviewEmoji[] = [];
  if (!Array.isArray(items)) return result;
  const seen = new Set<string>();
  for (const emoji of items) {
    if (!named(emoji) || seen.has(emoji.id) || emoji.available === false) continue;
    seen.add(emoji.id);
    result.push({ id: emoji.id, name: emoji.name, animated: emoji.animated === true });
  }
  return result;
}

export function readEmojiSource(body: unknown): EmojiSource | null {
  if (body == null || typeof body !== "object" || !("type" in body)) return null;
  if (body.type === "PACK" && "pack" in body) {
    const { pack } = body;
    if (pack === null) return { type: "PACK", pack: null };
    if (!named(pack) || !Array.isArray(pack.preview_emojis) || pack.available === false) return null;
    return { type: "PACK", pack: { id: pack.id, name: pack.name, previews: previews(pack.preview_emojis) } };
  }
  if (body.type === "APPLICATION" && "application" in body && named(body.application)) {
    return { type: "APPLICATION", name: body.application.name };
  }
  if (body.type === "GUILD" && "guild" in body && named(body.guild)) {
    const { id, name, icon, features, emojis, approximate_presence_count: count } = body.guild;
    const discoverable = Array.isArray(features) && features.includes("DISCOVERABLE");
    return { type: "GUILD", id, name, discoverable, previews: discoverable ? previews(emojis) : [],
      online: discoverable && typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : undefined,
      icon: typeof icon === "string" && /^(?:a_)?[a-f0-9]{32}$/.test(icon) ? icon : undefined };
  }
  return null;
}

export function lookupEmojiSource(id: string, receive: (source: EmojiSource | null) => void) {
  if (!snowflake(id)) return;
  const guild = getGuilds().find((entry) => entry.emojis.some((emoji) => emoji.id === id));
  const local = guild ? readEmojiSource({ type: "GUILD", guild: { id: guild.id, name: guild.name, icon: guild.icon, features: guild.features } }) : null;
  if (local?.type === "GUILD" && !local.discoverable) {
    receive(local);
    return;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => { controller.abort(); receive(local); }, 5000);
  const finish = (source: EmojiSource | null) => {
    if (controller.signal.aborted) return;
    clearTimeout(timeout);
    receive(source ?? local);
  };
  void api<unknown>("GET", `/emojis/${id}/source`, undefined, undefined, undefined, controller.signal).then(
    (body) => finish(readEmojiSource(body)), () => finish(null),
  );
  return () => { clearTimeout(timeout); controller.abort(); };
}
