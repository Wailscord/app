import { ALL } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import type { DirectoryApplication } from "./appDirectory";

export interface InstallTarget {
  type: 0 | 1;
  params: NonNullable<DirectoryApplication["install_params"]>;
}

export interface AppInstallLink {
  kind: "install";
  id: string;
  guildId?: string;
  locked: boolean;
  target?: InstallTarget;
}

const fields = new Set(["client_id", "scope", "permissions", "guild_id", "disable_guild_select", "integration_type"]);

export function appInstallLink(search: string): AppInstallLink | undefined {
  if (!search || search.length > 1001) return;
  const query = new URLSearchParams(search);
  for (const key of query.keys()) if (!fields.has(key) || query.getAll(key).length !== 1) return;
  const id = query.get("client_id"), guildId = query.get("guild_id") ?? undefined;
  const lock = query.get("disable_guild_select"), integration = query.get("integration_type");
  if (!snowflake(id) || guildId != null && !snowflake(guildId)) return;
  if (lock != null && lock !== "true" && lock !== "false" || lock === "true" && !guildId) return;
  if (integration != null && integration !== "0" && integration !== "1") return;
  const scopes = (query.get("scope") ?? "").split(/[+ ]+/).filter(Boolean);
  const permissions = query.get("permissions") ?? "0";
  if (!/^\d{1,20}$/.test(permissions) || (BigInt(permissions) & ~ALL) !== 0n) return;
  const link: AppInstallLink = { kind: "install", id, guildId, locked: lock === "true" };
  if (!scopes.length) return integration == null && permissions === "0" ? link : undefined;
  if (scopes.some((scope) => scope !== "bot" && scope !== "applications.commands") || new Set(scopes).size !== scopes.length) return;
  const bot = scopes.includes("bot");
  if (!bot && permissions !== "0" || integration === "1" && (bot || guildId)) return;
  link.target = { type: integration === "1" ? 1 : 0, params: { scopes, permissions } };
  return link;
}
