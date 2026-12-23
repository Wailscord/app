import { snowflake } from "@/utils/snowflake";

export interface OAuthRequest {
  kind: "oauth";
  clientId: string;
  scopes: string[];
  permissions: string;
  integrationType?: 0 | 1;
  guildId?: string;
  channelId?: string;
  locked: boolean;
  grant: Partial<Record<"response_type" | "redirect_uri" | "code_challenge" | "code_challenge_method" | "state" | "nonce", string>>;
}

const grantFields = ["response_type", "redirect_uri", "code_challenge", "code_challenge_method", "state", "nonce"] as const;
const fields = new Set<string>([...grantFields, "client_id", "scope", "permissions", "guild_id", "channel_id", "disable_guild_select", "integration_type", "prompt"]);

export function oauthRequest(search: string): OAuthRequest | undefined {
  if (search.length > 4096) return;
  const query = new URLSearchParams(search);
  for (const key of query.keys()) if (!fields.has(key) || query.getAll(key).length !== 1) return;
  const clientId = query.get("client_id"), guildId = query.get("guild_id") || undefined, channelId = query.get("channel_id") || undefined;
  const integration = query.get("integration_type"), permissions = query.get("permissions") || "0";
  if (!snowflake(clientId) || guildId && !snowflake(guildId) || channelId && !snowflake(channelId)) return;
  if (integration != null && integration !== "0" && integration !== "1" || !/^\d{1,20}$/.test(permissions)) return;
  const scopes = [...new Set((query.get("scope") ?? "").split(/[+ ]+/).filter((scope) => scope && scope !== "rpc.api"))];
  if (scopes.includes("bot") && !scopes.includes("applications.commands")) scopes.push("applications.commands");
  if (!scopes.length) return;
  const grant: OAuthRequest["grant"] = {};
  for (const key of grantFields) {
    const value = query.get(key);
    if (value) grant[key] = value;
  }
  return {
    kind: "oauth", clientId, scopes, permissions, integrationType: integration == null ? undefined : integration === "1" ? 1 : 0,
    guildId, channelId, locked: !!guildId && query.get("disable_guild_select") === "true", grant,
  };
}
