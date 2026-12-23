import { gracePeriods, type CreatorIntegration } from "@/discord/connections";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getGuild } from "../guild";
import { can } from "../permission";
import { canManageIntegrations } from "./guildIntegrations";
import { privatePanelSession } from "./privatePanelSession";

export type CreatorChange =
  | { action: "enable" | "sync" | "disable" }
  | { action: "update"; expire_behavior: 0 | 1; expire_grace_period: number; enable_emoticons?: boolean };

export async function connectedCreatorTypes(guildId: string, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && canManageIntegrations(guildId));
  const accounts = await session.request<{ type: string }[]>("GET", "/users/@me/connections");
  session.assertCurrent();
  const types = new Set<string>();
  for (const { type } of accounts) if (type === "twitch" || type === "youtube") types.add(type);
  return types;
}

function allowed(guildId: string, integration: CreatorIntegration, change: CreatorChange) {
  if (!snowflake(integration.id) || !canManageIntegrations(guildId) || integration.syncing) return false;
  if (change.action === "enable") return integration.enabled === false && !integration.revoked;
  if (!integration.enabled) return false;
  if (change.action === "sync") return !integration.revoked;
  if (change.action === "update" && !gracePeriods.includes(change.expire_grace_period)) return false;
  const behavior = change.action === "update" ? change.expire_behavior : integration.expire_behavior;
  return behavior === 0 || (behavior === 1 && can(Permissions.KICK_MEMBERS, getGuild(guildId)));
}

export function creatorIntegrationAction(guildId: string, integration: CreatorIntegration, current: () => boolean) {
  let pending: CreatorChange | undefined;
  const session = privatePanelSession(() => current() && !!pending && allowed(guildId, integration, pending));
  const base = `/guilds/${guildId}/integrations`;
  const path = `${base}/${integration.id}`;
  return async (change: CreatorChange) => {
    if (pending) throw new DOMException("Already submitted", "AbortError");
    pending = change;
    try {
      switch (change.action) {
        case "enable":
          await session.request("POST", base, { type: integration.type, id: integration.id });
          break;
        case "sync":
          await session.request("POST", `${path}/sync`);
          break;
        case "disable":
          await session.request("DELETE", path);
          break;
        case "update": {
          const { expire_behavior, expire_grace_period, enable_emoticons } = change;
          await session.request("PATCH", path, { expire_behavior, expire_grace_period,
            ...(integration.type === "twitch" ? { enable_emoticons } : {}) });
          break;
        }
      }
      session.assertCurrent();
    } catch (error) {
      pending = undefined;
      throw error;
    }
  };
}
