import type { Emoji, Guild, Role } from "@/discord/types";
import type { ListingGroup, RoleListing } from "@/views/roleSubscriptions/data";

export const SUBSCRIBER_EMOJI_LIMIT = 25;

export function subscriberEmojis({ features, roles, emojis }: Pick<Guild, "features" | "roles" | "emojis">) {
  if (!features.includes("ROLE_SUBSCRIPTIONS_ENABLED")) return [];
  const ids = new Set<string>();
  for (const role of roles) if (role.tags?.subscription_listing_id != null) ids.add(role.id);
  return emojis.filter((emoji): emoji is Emoji & { id: string } =>
    !!emoji.id && !!emoji.roles?.some((id) => ids.has(id)));
}

export function subscriberEmojiChoices(roles: Role[], groups: ListingGroup[]) {
  const choices: RoleListing[] = [];
  for (const group of groups) for (const tier of group.subscription_listings) {
    if (roles.some((role) => role.id === tier.role_id && role.tags?.subscription_listing_id === tier.id)) choices.push(tier);
  }
  return choices.sort((a, b) => Number(!!a.soft_deleted) - Number(!!b.soft_deleted));
}

export function validSubscriberRoles(roles: Role[], groups: ListingGroup[], ids: string[]) {
  if (!ids.length || new Set(ids).size !== ids.length) return false;
  const choices = subscriberEmojiChoices(roles, groups);
  return ids.every((id) => choices.some((tier) => tier.role_id === id));
}
