import type { ServerGuide } from "@/views/guilds/guide";
import type { RoleCatalog } from "@/views/roleSubscriptions/data";
import type { GuildProduct, ServerShopSettings } from "@/views/serverShop/data";
import type { Channel } from "@/discord/types";
import { deleteChannel } from "./channel";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";

export interface RolePreview {
  userId: string;
  roleIds: readonly string[];
  section?: "integrations";
  newcomer?: { channelIds: ReadonlySet<string>; guide?: ServerGuide };
  shop?: { section: "subscriptions" | "products"; settings: ServerShopSettings; roles: RoleCatalog; products: GuildProduct[]; channels?: readonly Channel[] };
}

export const useRolePreviewStore = defineStore(() => ({ v: 0, byGuild: new Map<string, RolePreview>() }));

export function getRolePreview(guildId: string | null | undefined) {
  return guildId ? useRolePreviewStore.getState().byGuild.get(guildId) : undefined;
}

export function useRolePreview(guildId: string | null | undefined) {
  return useRolePreviewStore(() => getRolePreview(guildId));
}

on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => {
  const { byGuild } = useRolePreviewStore.getState();
  if (!byGuild.size) return;
  for (const { shop } of byGuild.values()) for (const { id } of shop?.channels ?? []) deleteChannel(id);
  byGuild.clear();
  touch(useRolePreviewStore);
});
