import { ChannelType, type Channel, type Guild, type Role } from "@/discord/types";
import { validIconChange } from "@/discord/roleIcons";
import { t } from "@/i18n";
import { ELEVATED, hasPermission, parsePermissions, Permissions as P } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import type { ListingGroup, RoleListing, RoleTrial } from "@/views/roleSubscriptions/data";
import { getChannel, getGuildChannels } from "../channel";
import { getGuild, getRole, getRoles } from "../guild";
import { getMember } from "../member";
import { can, computePermissions } from "../permission";
import { getRolePreview } from "../rolePreview";
import { getCurrentUserId } from "../user";
import { roleAccess } from "./rolePolicy";
import type { CreatorPanelProps } from "./serverCreator";
import { saveSubscriberEmoji, subscriberEmojis } from "./serverCreatorEmoji";
import { SUBSCRIBER_EMOJI_LIMIT } from "./serverCreatorEmojiPolicy";
import { activeTier, creationTypes, eligibleChannel, grantsChannel, listingPatch, MAX_TIERS,
  safeTierRole, TRIAL_LIMITS, trialPatch, type TierDraft } from "./serverCreatorTiersPolicy";

type Panel = Pick<CreatorPanelProps, "guild" | "groups" | "trials" | "application" | "readOnly" | "busy" | "session" | "update">;
export type TierCommand = "save" | "publish" | "archive" | "delete";

export function tierChannels(guildId: string) {
  return getGuildChannels(guildId).filter((channel) => eligibleChannel(channel.type) && can(P.VIEW_CHANNEL | P.MANAGE_ROLES, channel));
}

function hierarchy(guild: Guild) {
  const account = getCurrentUserId();
  if (!account || getRolePreview(guild.id)) return;
  return roleAccess(guild, getRoles(guild.id), account, getMember(guild.id, account), computePermissions(guild), false);
}

export function importChannels(guild: Guild, role: Role, channels: Channel[]) {
  const everyone = getRole(guild.id, guild.id);
  if (!everyone || role.managed || role.tags?.subscription_listing_id != null || !/^\d+$/.test(role.permissions) ||
    (BigInt(role.permissions) & ELEVATED) || !hierarchy(guild)?.canEdit(role)) return [];
  return channels.filter((channel) => grantsChannel(channel, everyone, role));
}

export function tierTarget(guild: Guild, listing: RoleListing) {
  const role = getRole(guild.id, listing.role_id);
  return safeTierRole(role, guild.id, listing) && hierarchy(guild)?.belowHighest(role) ? role : undefined;
}

export function allChannelsRole(guildId: string, roleId?: string) {
  return !!roleId && hasPermission(parsePermissions(getRole(guildId, roleId)?.permissions), P.VIEW_CHANNEL);
}

function targetError(panel: Panel, draft: TierDraft) {
  const guild = getGuild(panel.guild.id), listing = draft.listing;
  const group = panel.groups[0];
  if (!guild || panel.readOnly || !snowflake(guild.id) || !hierarchy(guild) || group && !snowflake(group.id) ||
    !guild.features.includes("ROLE_SUBSCRIPTIONS_ENABLED") || !panel.application || panel.application.guild_id !== guild.id ||
    panel.application.type !== 4 || !snowflake(panel.application.id)) return t("RW4lJz");
  if (listing) {
    const current = group?.subscription_listings.find((item) => item.id === listing.id);
    if (!current || current.role_id !== listing.role_id || current.application_id !== listing.application_id ||
      current.application_id !== panel.application.id || current.archived !== listing.archived ||
      current.published !== listing.published || !snowflake(current.id) || !tierTarget(guild, current)) return t("RW4lJz");
  } else if ((group?.subscription_listings.filter(activeTier).length ?? 0) >= MAX_TIERS) return t("nHRSvM", { maxTiers: MAX_TIERS });
}

export function tierError(panel: Panel, draft: TierDraft, prices: readonly number[]) {
  const missing = targetError(panel, draft);
  if (missing) return missing;
  const { listing, name, description, price, image, trialDays, trialLimit, icon, channels, perks } = draft;
  if (listing && !activeTier(listing)) return t("nhbtEl");
  if (!name.trim() || name.length > 100) return `${t("grbGJ+")}: ${t("eJEUvD")}`;
  if (!description.trim()) return `${t("1w2WcX")}: ${t("eJEUvD")}`;
  const listings = panel.groups[0]?.subscription_listings ?? [];
  if (!price || !Number.isSafeInteger(price) || price < 0 || !prices.includes(price) && listing?.subscription_plans[0]?.price !== price ||
    listings.some((other) => other.id !== listing?.id && activeTier(other) && other.subscription_plans[0]?.price === price)) return t("88XZDs");
  if (!image && !listing?.image_asset) return `${t("RUBM2q")}: ${t("eJEUvD")}`;
  if (image && !validIconChange(image, null) || icon && !validIconChange(icon.icon, icon.unicode_emoji)) return t("HFyKsa");
  if (trialDays != null && (![1, 7].includes(trialDays) || trialLimit != null && !TRIAL_LIMITS.includes(trialLimit))) return t("NB9NLF");
  const guild = getGuild(panel.guild.id);
  if (!guild) return t("RW4lJz");
  if (draft.allChannels && !allChannelsRole(guild.id, listing?.role_id) && allChannelsRole(guild.id, guild.id)) return t("RW4lJz");
  const seen = new Set<string>();
  for (const benefit of channels) {
    const { ref_id: id, template, sourceRole, sourceListing } = benefit;
    if (!id || seen.has(id)) return t("XpUuoU");
    seen.add(id);
    if (template) {
      if (listing || !creationTypes(guild).includes(template.type) || !can(P.MANAGE_CHANNELS, guild) || !template.name.trim()) return t("XpUuoU");
      continue;
    }
    const channel = getChannel(id);
    if (!snowflake(id) || channel?.guild_id !== guild.id || !eligibleChannel(channel.type) || !can(P.VIEW_CHANNEL | P.MANAGE_ROLES, channel)) return t("XpUuoU");
    if (sourceRole) {
      const role = getRole(guild.id, sourceRole);
      if (!role || !importChannels(guild, role, [channel]).length) return t("RW4lJz");
    }
    if (sourceListing) {
      const source = listings.find((item) => item.id === sourceListing && activeTier(item));
      if (!source || !tierTarget(guild, source) || !source.role_benefits.benefits.some((b) => b.ref_id === id)) return t("RW4lJz");
    }
  }
  if (perks.some((perk) => !perk.name.trim() || !perk.description.trim())) return t("eJEUvD");
  for (const items of [channels, perks]) for (const benefit of items) {
    if (benefit.emoji_id && !guild.emojis.some((e) => e.id === benefit.emoji_id && e.available !== false)) return t("61wfmh");
  }
  if (!draft.emojiChanges.size) return;
  const emojis = subscriberEmojis(guild);
  let count = listing ? emojis.filter((e) => e.roles?.includes(listing.role_id)).length : 0;
  for (const [id, { emoji, add }] of draft.emojiChanges) {
    const current = emojis.find((item) => item.id === id);
    if (!current || current.roles?.length !== emoji.roles?.length || current.roles?.some((role) => !emoji.roles?.includes(role)) ||
      current.roles?.some((role) => !listings.some((l) => l.role_id === role && tierTarget(guild, l)))) return t("61wfmh");
    count += add ? 1 : -1;
  }
  if (count > SUBSCRIBER_EMOJI_LIMIT) return t("zuwely", { premiumEmojiMaximum: SUBSCRIBER_EMOJI_LIMIT });
}

function assertAllowed(error: string | undefined) {
  if (error) throw new Error(error);
}

export async function createTierChannel(panel: Panel, draft: TierDraft, name: string, type: number, parentId?: string) {
  const id = panel.guild.id;
  const check = () => {
    assertAllowed(targetError(panel, draft));
    const guild = getGuild(id);
    if (!guild) throw new Error(t("RW4lJz"));
    const category = parentId ? getChannel(parentId) : undefined;
    if (panel.busy || draft.listing && !activeTier(draft.listing) || !name.trim() || name.length > 100 || !creationTypes(guild).includes(type) ||
      parentId && (category?.guild_id !== id || category.type !== ChannelType.GUILD_CATEGORY) ||
      !can(P.MANAGE_CHANNELS | P.MANAGE_ROLES | P.VIEW_CHANNEL, category ?? guild)) throw new Error(t("RW4lJz"));
  };
  check();
  const channel = await panel.session.request<Channel>("POST", `/guilds/${id}/channels`, {
    name: name.trim(), type, parent_id: parentId, permission_overwrites: [{ id, type: 0, allow: "0", deny: String(P.VIEW_CHANNEL) }],
  }, undefined, check);
  if (!snowflake(channel.id) || channel.guild_id !== id || channel.type !== type) throw new Error(t("XpUuoU"));
  return channel.id;
}

async function saveExtras(panel: Panel, draft: TierDraft, check: () => void, accept: (patch: Partial<TierDraft>) => void) {
  const { session, guild: { id } } = panel;
  const listing = draft.listing;
  if (!listing) throw new Error(t("RW4lJz"));
  if (draft.color != null || draft.icon) {
    await session.request("PATCH", `/guilds/${id}/roles/${listing.role_id}`, { color: draft.color, ...draft.icon }, undefined, check);
    accept({ color: undefined, icon: undefined });
  }
  const trial = trialPatch(draft, panel.trials.find((item) => item.id === listing.id));
  if (trial) {
    const accepted = await session.request<RoleTrial>("PATCH", `/guilds/${id}/role-subscriptions/subscription-listings/${listing.id}/trial`, trial, undefined, check);
    if (accepted.id !== listing.id) throw new Error(t("RW4lJz"));
    panel.trials = [...panel.trials.filter((item) => item.id !== listing.id), accepted];
    panel.update({ trials: panel.trials });
  }
  let remaining = draft.emojiChanges;
  for (const [emojiId, { emoji, add }] of draft.emojiChanges) {
    const roles = add ? [...emoji.roles ?? [], listing.role_id] : (emoji.roles ?? []).filter((r) => r !== listing.role_id);
    await saveSubscriberEmoji(session, id, panel.groups, roles.length ? { emoji, roles } : { emoji, remove: true }, check);
    remaining = new Map(remaining);
    remaining.delete(emojiId);
    accept({ emojiChanges: remaining });
  }
}

export async function submitTier(props: Panel, initial: TierDraft, prices: readonly number[], command: TierCommand,
  checkpoint: (draft: TierDraft) => void) {
  const panel = { ...props };
  const { session, guild: { id }, update } = panel;
  let draft = initial;
  let group = panel.groups[0];
  const base = `/guilds/${id}/role-subscriptions`;
  const check = () => {
    if (panel.busy) throw new Error(t("RW4lJz"));
    assertAllowed(command === "save" || command === "publish" ? tierError(panel, draft, prices) : targetError(panel, draft));
  };
  const acceptGroup = (next: ListingGroup) => {
    group = next;
    panel.groups = [next, ...panel.groups.slice(1)];
    update({ groups: panel.groups });
  };
  const acceptDraft = (patch: Partial<TierDraft>) => {
    draft = { ...draft, ...patch };
    checkpoint(draft);
  };
  const acceptListing = (next: RoleListing) => {
    if (!snowflake(next.id) || !snowflake(next.role_id) || draft.listing && (next.id !== draft.listing.id || next.role_id !== draft.listing.role_id) ||
      panel.application && next.application_id !== panel.application.id) throw new Error(t("RW4lJz"));
    const listings = group.subscription_listings;
    acceptGroup({ ...group, subscription_listings: draft.listing ? listings.map((item) => item.id === next.id ? next : item) : [...listings, next] });
    acceptDraft({ listing: next, image: undefined, channels: next.role_benefits.benefits.filter((b) => b.ref_type === 1),
      perks: next.role_benefits.benefits.filter((b) => b.ref_type === 2) });
  };
  session.assertCurrent();
  check();
  if (command !== "save" && !draft.listing) throw new Error(t("v7lRIh"));
  if (!group) {
    const created = await session.request<ListingGroup>("POST", `${base}/group-listings`, {}, undefined, check);
    if (!snowflake(created.id)) throw new Error(t("RW4lJz"));
    acceptGroup({ ...created, subscription_listings: created.subscription_listings ?? [] });
  }
  const path = `${base}/group-listings/${group.id}`;
  const listings = `${path}/subscription-listings`;
  const current = draft.listing;
  if (command === "delete" && current) {
    if (!current.archived) throw new Error(t("RW4lJz"));
    const counts = await session.request<Record<string, number>>("GET", `/guilds/${id}/roles/member-counts`);
    if ((counts[current.role_id] ?? 0) !== 0) throw new Error(t("ABeonY", { listingMemberCount: counts[current.role_id] }));
    await session.request("DELETE", `${listings}/${current.id}`, undefined, undefined, check);
    acceptGroup({ ...group, subscription_listings: group.subscription_listings.filter((item) => item.id !== current.id) });
    update({ trials: panel.trials.filter((trial) => trial.id !== current.id) });
    return;
  }
  if (command === "archive" && current) {
    if (current.archived) throw new Error(t("RW4lJz"));
    acceptListing(await session.request("POST", `${listings}/${current.id}/archive`, undefined, undefined, check));
    return;
  }
  if (command === "publish" && current?.published) throw new Error(t("RW4lJz"));
  if (!current) {
    for (const benefit of draft.channels) {
      const channel = benefit.template;
      if (!channel) continue;
      const existing = getGuildChannels(id).find((c) => c.name === channel.name && eligibleChannel(c.type));
      const created = existing ?? await session.request<Channel>("POST", `/guilds/${id}/channels`, {
        name: channel.name, type: channel.type, topic: channel.topic,
      }, undefined, check);
      if (!snowflake(created.id) || created.guild_id !== id) throw new Error(t("XpUuoU"));
      acceptDraft({ channels: draft.channels.map((item) => item === benefit ? { ...item, template: undefined, ref_id: created.id } : item) });
    }
  }
  const patch = command === "publish" ? { published: true } : listingPatch(draft, allChannelsRole(id, current?.role_id));
  if (Object.keys(patch).length) {
    acceptListing(await session.request<RoleListing>(current ? "PATCH" : "POST", current ? `${listings}/${current.id}` : listings, patch, undefined, check));
    const refreshed = await session.request<ListingGroup>("GET", path, undefined, { include_archived_listings: ["true"] });
    if (refreshed.id !== group.id) throw new Error(t("RW4lJz"));
    const missing = group.subscription_listings.filter((item) => !refreshed.subscription_listings.some((other) => other.id === item.id));
    acceptGroup({ ...refreshed, subscription_listings: [...refreshed.subscription_listings, ...missing] });
  }
  if (command === "save") await saveExtras(panel, draft, check, acceptDraft);
}
