import { testModeOrigin } from "@/stores/testMode";
import { clientPlatform } from "@/platform/phone";
import type { Member } from "./types";

export const WHITEBOARD_APPLICATION_ID = "1070087967294631976";
export const WHITEBOARD_SCOPES = ["identify", "rpc.activities.write", "guilds.members.read", "applications.commands", "guilds"] as const;

export interface EmbeddedActivityLocation {
  id: string;
  kind: "gc" | "gcm" | "pc" | "pcm" | "party";
  channel_id?: string;
  guild_id?: string;
}

export interface ActivityContentClassification {
  developer_age_restricted?: boolean;
  discord_classifications?: number | string;
  agency_ratings?: { esrb?: { rating: number }; gop?: { classification: number }; igdb?: { themes?: number[] } };
}

export interface EmbeddedActivityInstance {
  application_id: string;
  launch_id: string;
  composite_instance_id: string;
  location: EmbeddedActivityLocation;
  participants: { user_id: string; session_id: string; nonce?: string; member?: Member }[];
  content_classification?: { loaded: boolean; data?: ActivityContentClassification | null };
}

export interface EmbeddedActivityApplication {
  id: string;
  name: string;
  description: string;
  icon?: string | null;
  rpc_origins?: string[];
  privacy_policy_url?: string;
  terms_of_service_url?: string;
  flags?: number;
  content_classification?: ActivityContentClassification;
  embedded_activity_config?: {
    requires_age_gate?: boolean;
    supported_platforms?: string[];
  };
  integration_types_config?: Record<string, { oauth2_install_params?: { scopes: string[]; permissions?: string } }>;
}

export interface EmbeddedActivityAuthorization {
  application: EmbeddedActivityApplication;
  user: { id: string; username: string; discriminator: string; public_flags: number; avatar?: string | null; global_name?: string | null };
  scopes: string[];
  expires: string;
}

export interface ActivityLaunchContext {
  instance: EmbeddedActivityInstance;
  application: EmbeddedActivityApplication;
  proxyTicket?: string;
  accountId: string;
  sessionId: string;
}

export function activityInstance(value: unknown): EmbeddedActivityInstance | undefined {
  return validActivityInstance(value) ? value : undefined;
}

function validActivityInstance(value: unknown): value is EmbeddedActivityInstance {
  if (!isActivityRecord(value) || typeof value.application_id !== "string" || !value.application_id ||
    typeof value.launch_id !== "string" || !value.launch_id || typeof value.composite_instance_id !== "string" || !value.composite_instance_id ||
    !isActivityRecord(value.location) || typeof value.location.id !== "string" || !value.location.id ||
    !["gc", "gcm", "pc", "pcm", "party"].includes(String(value.location.kind)) || !Array.isArray(value.participants)) return false;
  if (value.location.channel_id !== undefined && typeof value.location.channel_id !== "string" ||
    value.location.guild_id !== undefined && typeof value.location.guild_id !== "string") return false;
  if (value.participants.some((p) => !isActivityRecord(p) || typeof p.user_id !== "string" || !p.user_id || typeof p.session_id !== "string" || !p.session_id ||
    p.nonce !== undefined && typeof p.nonce !== "string")) return false;
  return true;
}

export function isActivityRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function sameActivity(a: EmbeddedActivityInstance, b: EmbeddedActivityInstance): boolean {
  return a.application_id === b.application_id && a.location.id === b.location.id && a.launch_id === b.launch_id &&
    a.composite_instance_id === b.composite_instance_id && a.location.kind === b.location.kind &&
    a.location.guild_id === b.location.guild_id && a.location.channel_id === b.location.channel_id;
}

export function isSelfActivity(instance: EmbeddedActivityInstance, accountId: string | null, sessionId: string): boolean {
  return !!accountId && !!sessionId && instance.participants.some((p) => p.user_id === accountId && p.session_id === sessionId);
}

export function applicationOrigin(applicationId: string): string {
  if (!/^[1-9][0-9]{0,19}$/.test(applicationId)) throw new Error("Invalid activity application.");
  return `https://${applicationId}.discordsays.com`;
}

export function isDiscordActivityMedia(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.href !== value || value.includes("#") ||
      url.pathname === "/" || !["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname)) return false;
    for (const key of url.searchParams.keys()) {
      if (["access_token", "refresh_token", "discord_proxy_ticket"].includes(key.toLowerCase())) return false;
    }
    return true;
  } catch { return false; }
}

export function activityOrigin(applicationId: string): string {
  return new URL(testModeOrigin(applicationId) ?? applicationOrigin(applicationId)).origin;
}

export function activityFrameURL(context: ActivityLaunchContext, frameId: string, shim: "1" | "2" = "1"): string {
  const instance = context.instance;
  if (!frameId || !instance.composite_instance_id || /^[0-9]+$/.test(instance.composite_instance_id)) throw new Error("Discord did not supply a current activity instance.");
  const url = new URL(testModeOrigin(instance.application_id) ?? applicationOrigin(instance.application_id));
  if (typeof window !== "undefined" && url.origin === window.location?.origin) throw new Error("An activity cannot use the client origin.");
  for (const key of ["channel_id", "guild_id", "discord_proxy_ticket"]) url.searchParams.delete(key);
  url.searchParams.set("instance_id", instance.composite_instance_id);
  url.searchParams.set("location_id", instance.location.id);
  url.searchParams.set("launch_id", instance.launch_id);
  if (instance.location.channel_id) url.searchParams.set("channel_id", instance.location.channel_id);
  if (instance.location.guild_id) url.searchParams.set("guild_id", instance.location.guild_id);
  if (context.proxyTicket) url.searchParams.set("discord_proxy_ticket", context.proxyTicket);
  url.searchParams.set("surface", "5");
  url.searchParams.set("frame_id", frameId);
  url.searchParams.set("platform", clientPlatform);
  url.searchParams.set("discord_shim", shim);
  return url.href;
}
