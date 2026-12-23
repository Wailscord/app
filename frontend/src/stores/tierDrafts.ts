import type { Channel } from "@/discord/types";
import type { TierDraft } from "./actions/serverCreatorTiersPolicy";
import { TIER_PREVIEW } from "./channel";
import { defineStore } from "./core";
import { on } from "./dispatcher";
import { getRolePreview } from "./rolePreview";

export interface TierEditor { key: string; draft: TierDraft; dirty: boolean; error?: string }

export const useTierDrafts = defineStore(() => ({ v: 0, open: new Map<string, readonly TierEditor[]>() }));
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => useTierDrafts.setState({ open: new Map() }));

const none: readonly TierEditor[] = [];
export const openTiers = (guildId: string) => useTierDrafts.getState().open.get(guildId) ?? none;
export const keepTiers = (guildId: string, editors: readonly TierEditor[]) => useTierDrafts.setState(({ open }) => ({ open: new Map(open).set(guildId, editors) }));
export function releaseTiers(guildId: string) { if (!getRolePreview(guildId)) keepTiers(guildId, none); }

export const tiersComplete = (guildId: string) => openTiers(guildId).every(({ draft }) => draft.name.trim() && draft.description.trim() && draft.price != null && (draft.image || draft.listing?.image_asset));

export function draftChannels(guildId: string): Channel[] {
  const channels = openTiers(guildId).flatMap(({ draft }) => draft.channels.flatMap(({ template }) => template ?? []));
  return [...new Map(channels.map((channel) => [channel.id, { ...channel, guild_id: guildId, flags: TIER_PREVIEW }])).values()];
}
