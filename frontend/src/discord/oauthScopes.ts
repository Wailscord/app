import { t, type MessageKey } from "@/i18n";
import { identityScopeLabels } from "./connections";

const descriptions: Record<string, MessageKey> = {
  bot: "pRpdox", openid: "R5IKv1", identify: "DD9KQh", "identify.premium": "xhQsxx", email: "rvFS2t", connections: "1AwaU1",
  "messages.read": "jVXrHb", guilds: "QKGJkC", "guilds.join": "ETGDR9", "guilds.members.read": "o6M1aS", "guilds.channels.read": "BWGAgt",
  "gdm.join": "55B4wA", rpc: "EDBEeK", "rpc.notifications.read": "6kDHWV",
  "rpc.voice.read": "rznmpz", "rpc.voice.write": "531s7c", "rpc.video.read": "zbUSWO", "rpc.video.write": "y+MdAM",
  "rpc.screenshare.read": "b0i0CO", "rpc.screenshare.write": "9Rmxux", "rpc.activities.write": "KQwJDf",
  ...identityScopeLabels,
  "applications.builds.upload": "Iwbtgk", "applications.builds.read": "ZkZCCW", "applications.commands": "H4q49X",
  "applications.commands.update": "mxeq6u", "applications.commands.permissions.update": "7SIoW7",
  "applications.store.update": "Rba/Xn", "applications.entitlements": "xeNgGI",
  "activities.invites.write": "IM4Cje", "activities.read": "4+tSce", "activities.write": "6OsWXX", "orbs_arcade.play": "pIam91",
  "relationships.read": "521/7W", "relationships.write": "qR/txQ", voice: "XK5zdO", "dm_channels.read": "w8emlT",
  "dm_channels.messages.read": "FHeB8p", "dm_channels.messages.write": "mdh+xY",
  "personal.relationships.read": "521/7W", "personal.dm_channels.read": "w8emlT", "personal.dm_channels.messages.read": "FHeB8p",
  "personal.guilds.channels.read": "BWGAgt", "personal.guilds.channels.messages.read": "+7+Hvl", "personal.activities.write": "6OsWXX",
  "personal.mentions.read": "Alcf2G", "personal.guilds.messages.search": "N1P8Wp", "personal.dm_channels.messages.search": "UVkUVk",
  "role_connections.write": "Bv0wZj", "presences.read": "JUWeyf", "presences.write": "apHLwv", "gateway.connect": "uJd+85",
  "payment_sources.country_code": "hycwLK", "sdk.social_layer_presence": "F7J4NE", "sdk.social_layer": "F7J4NE",
  "webhook.incoming": "sU+oPw",
};

const order = Object.keys(descriptions);

export function isSocialLayer(scopes: readonly string[]) {
  return scopes.includes("sdk.social_layer") || scopes.includes("sdk.social_layer_presence");
}

export const unknownScope = (scopes: readonly string[]) => scopes.find((scope) => !Object.hasOwn(descriptions, scope));

export const accountScopes = (scopes: readonly string[]) =>
  order.filter((scope) => scope !== "webhook.incoming" && scopes.includes(scope));

export function scopePermissions(scope: string, scopes: readonly string[]): string[] {
  if (scope === "sdk.social_layer" || scope === "sdk.social_layer_presence") {
    const full = scope === "sdk.social_layer";
    const permissions = full ? [t("Pl1dTW"), t("hc/+yg"), t("mPRcyT"), t("F7J4NE"), t("2wxXX9")] : [t("Pl1dTW"), t("mPRcyT"), t("F7J4NE"), t("syJLx9")];
    if (!scopes.includes("application_identities.write")) permissions.push(t("1zioRF"));
    return permissions;
  }
  if (scope === "guilds.members.read" && scopes.includes("voice")) return [t("OSvmfH")];
  return [Object.hasOwn(descriptions, scope) ? t(descriptions[scope]) : scope];
}
