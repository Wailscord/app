import type { Emoji } from "@/discord/types";
import { t } from "@/i18n";
import type { ListingGroup } from "@/views/roleSubscriptions/data";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { emojiNameError, getGuildEmojiAccess, validateEmojiUpload } from "./guildEmoji";
import type { PrivatePanelSession } from "./privatePanelSession";
import { SUBSCRIBER_EMOJI_LIMIT, subscriberEmojis, validSubscriberRoles } from "./serverCreatorEmojiPolicy";

export { subscriberEmojis };

export type SubscriberEmojiChange =
  | { image: string; name: string; roles: string[] }
  | { emoji: Emoji; roles: string[] }
  | { emoji: Emoji; name: string }
  | { emoji: Emoji; remove: true };

export async function fetchSubscriberEmojis(session: PrivatePanelSession, guildId: string) {
  const before = getGuildEmojiAccess(guildId)?.emojis;
  if (!before) throw new Error(t("RW4lJz"));
  const emojis = await session.request<Emoji[]>("GET", `/guilds/${guildId}/emojis`);
  session.assertCurrent();
  if (!Array.isArray(emojis) || emojis.some((emoji) => typeof emoji?.id !== "string")) throw new Error(t("4sILBU"));
  if (getGuildEmojiAccess(guildId)?.emojis === before) emit("GUILD_EMOJIS_UPDATE", { guild_id: guildId, emojis });
  return emojis;
}

function sameRoles(current: Emoji, expected: string[]) {
  return current.roles?.length === expected.length && expected.every((role) => current.roles?.includes(role));
}

export async function saveSubscriberEmoji(session: PrivatePanelSession, guildId: string, groups: ListingGroup[],
  change: SubscriberEmojiChange, validate?: () => void) {
  const previous = "emoji" in change ? change.emoji : undefined;
  const roles = "roles" in change ? change.roles : undefined;
  const name = "name" in change ? change.name : undefined;
  if ("image" in change) validateEmojiUpload(change.name, change.image);
  else if (name !== undefined) {
    const error = emojiNameError(name);
    if (error) throw new Error(error);
  }
  function beforeWrite() {
    validate?.();
    const guild = getGuild(guildId);
    const access = getGuildEmojiAccess(guildId);
    if (!guild?.features.includes("ROLE_SUBSCRIPTIONS_ENABLED") || !access ||
      (roles && !validSubscriberRoles(guild.roles, groups, roles))) throw new Error(t("RW4lJz"));
    const premium = subscriberEmojis(guild);
    if (!previous) {
      if (!access.canUpload) throw new Error(t("RW4lJz"));
      if (premium.length >= SUBSCRIBER_EMOJI_LIMIT) throw new Error(t("jP/Rqm"));
      return;
    }
    const target = premium.find((emoji) => emoji.id === previous.id);
    if (!target || !access.canEdit(target) || (name !== undefined ? previous.name !== target.name : !sameRoles(target, previous.roles ?? []))) {
      throw new Error(t("RW4lJz"));
    }
  }
  const path = `/guilds/${guildId}/emojis`;
  const method = "image" in change ? "POST" : "remove" in change ? "DELETE" : "PATCH";
  const body = "image" in change ? { name, image: change.image, roles } : roles ? { roles } : name !== undefined ? { name } : undefined;
  const saved = await session.request<Emoji>(method, previous ? `${path}/${previous.id}` : path, body, undefined, beforeWrite);
  session.assertCurrent();
  const current = getGuildEmojiAccess(guildId)?.emojis;
  if (!current) return;
  let emojis: Emoji[];
  if ("remove" in change) {
    if (!current.some((emoji) => emoji.id === change.emoji.id)) return;
    emojis = current.filter((emoji) => emoji.id !== change.emoji.id);
  } else {
    if (!saved?.id || !saved.name || (previous && saved.id !== previous.id) || (roles && !sameRoles(saved, roles))) throw new Error(t("4sILBU"));
    const target = current.find((emoji) => emoji.id === saved.id);
    if (!previous) {
      if (target) return;
      emojis = [...current, saved];
    } else {
      if (!target || (roles ? !sameRoles(target, previous.roles ?? []) : target.name !== previous.name)) return;
      const patch = roles ? { roles: saved.roles } : { name: saved.name };
      emojis = current.map((emoji) => emoji === target ? { ...emoji, ...patch } : emoji);
    }
  }
  emit("GUILD_EMOJIS_UPDATE", { guild_id: guildId, emojis });
}
