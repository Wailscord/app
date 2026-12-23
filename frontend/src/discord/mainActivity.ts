import { ApplicationFlag, applicationFlags } from "./applicationFlags";
import { gameIsRestricted, type GameRecord } from "./games";
import { snowflake } from "@/utils/snowflake";
import { isApplicationInTestMode } from "@/stores/testMode";

export interface MainActivityApplication extends Pick<GameRecord, "id" | "name" | "content_classification"> {
  bot?: { id: string } | null;
  conjure_project_id?: string | null;
  flags?: string | number | null;
  flags_new?: string | number | null;
  embedded_surfaces?: readonly number[] | null;
  embedded_activity_config?: { supported_platforms?: readonly string[]; requires_age_gate?: boolean } | null;
}

export interface ChannelActivityTarget {
  channelId: string;
  guildSource?: true;
  appChannel?: true;
  voiceCallId?: string;
  guildId?: string;
  instanceId?: string;
  botId?: string;
}

export function mainActivitySupported(app: MainActivityApplication, allowed: boolean | null | undefined, surface: 0 | 1 | 2 = 0): boolean {
  const config = app.embedded_activity_config;
  return snowflake(app.id) && !!app.name && app.embedded_surfaces?.includes(surface) === true &&
    (!config?.supported_platforms || config.supported_platforms.includes("web")) &&
    !(config?.requires_age_gate && allowed === false) && !gameIsRestricted(app, allowed === true);
}

export function platformUnsupported({ embedded_surfaces: surfaces, embedded_activity_config: config }: MainActivityApplication): boolean {
  return !!surfaces?.length && !!config?.supported_platforms && !config.supported_platforms.includes("web");
}

export function mainActivityEligible(app: MainActivityApplication, allowed: boolean | null | undefined): boolean {
  if (isApplicationInTestMode(app.id)) return mainActivitySupported(app, allowed);
  return (applicationFlags(app) & ApplicationFlag.ContextlessActivity) !== 0n && mainActivitySupported(app, allowed);
}

export interface MainActivityLink {
  customId?: string;
  referrerId?: string;
  frameLink?: { hash: string; expiresAt: number };
}

export function validFrameHash(hash: string): boolean {
  if (!hash || hash.length > 512 || !/^[A-Za-z0-9._~!$&'()*+,;=:@/?%#-]+$/.test(hash)) return false;
  try {
    const decoded = decodeURIComponent(hash);
    return !!decoded.trim() && !/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufffd]/u.test(decoded) &&
      !/(?:^|[?#&;/])(?:access_token|refresh_token|token|discord_proxy_ticket|password|code)=/i.test(decoded);
  } catch { return false; }
}

export interface ActivityBookmark extends MainActivityLink {
  linkId?: string;
  channelId?: string;
}

export function validActivityCustomId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64 &&
    !/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufffd\ud800-\udfff]/u.test(value);
}

export function activityLinkParts(raw: string): { type: "managed" | "quick"; id: string } | undefined {
  const match = /^([01])-(\d{1,20})$/.exec(raw);
  if (match) return { type: match[1] === "0" ? "managed" : "quick", id: match[2] };
}

export function activityBookmark(params: URLSearchParams): ActivityBookmark {
  const bookmark: ActivityBookmark = {};
  const custom = params.get("custom_id"), link = params.get("link_id");
  const referrer = params.get("referrer_id"), channel = params.get("channel_id");
  if (validActivityCustomId(custom)) bookmark.customId = custom;
  if (link && activityLinkParts(link)) bookmark.linkId = link;
  if (snowflake(referrer)) bookmark.referrerId = referrer;
  if (snowflake(channel)) bookmark.channelId = channel;
  return bookmark;
}

export function activityLaunchLink(bookmark: ActivityBookmark, customId?: string, authorId?: string): MainActivityLink {
  const custom = bookmark.customId ?? customId;
  const referrer = bookmark.referrerId ?? authorId;
  const result: MainActivityLink = {};
  if (validActivityCustomId(custom)) result.customId = custom;
  if (snowflake(referrer)) result.referrerId = referrer;
  return result;
}

export interface MainActivityPreferences {
  testModeOrigin?: string;
  frameRefresh?: boolean;
  shimV2?: boolean;
  theme: string; density: string; fontScale: number; compact: boolean; reducedMotion: boolean;
  highContrast: boolean; forcedColors: boolean; underlineLinks: boolean; hidePersonalInformation: boolean;
}

export interface MainActivityBounds { left: number; top: number; width: number; height: number; visible: boolean; pip?: boolean; muted?: boolean; popOut?: boolean }

export interface MainActivityConsent {
  id: string;
  userInstall: boolean;
  application: { id: string; name: string; icon: string | null; flags_new?: string; privacy_policy_url?: string; terms_of_service_url?: string };
  scopes: string[];
  disclosures: number[];
}

export interface MainActivityPoint { x: number; y: number }

export type MainActivityMenuItem = { type: "separator" } | {
  type: "item" | "checkbox" | "radio";
  id: string;
  label: string;
  subtext?: string;
  icon?: string;
  color?: "default" | "brand" | "danger" | "premium" | "success";
  disabled?: boolean;
  checked?: boolean;
  group?: string;
  items?: MainActivityMenuItem[];
};

export type MainActivityResourceMenu = MainActivityPoint & (
  | { type: "user" | "channel"; id: string }
  | { type: "message"; id: string; channel_id: string }
  | { type: "image"; url: string }
);

export interface MainActivityContent {
  title?: string;
  subtitle?: string;
  imageUrl?: string;
  customLink: boolean;
  attachments?: { name: string; type: string; size: number }[];
  limit: number;
}

export type MainActivityPrompt =
  | { type: "authorize"; consent: MainActivityConsent }
  | { type: "externalLink"; requestId: string; url: string }
  | { type: "relaunch"; requestId: string }
  | { type: "profile"; requestId: string; userId: string; popout?: MainActivityPoint }
  | { type: "menu"; requestId: string; menu: MainActivityPoint & { type: "custom"; items: MainActivityMenuItem[] } }
  | { type: "resourceMenu"; requestId: string; menu: MainActivityResourceMenu }
  | { type: "gameProfile"; requestId: string; gameId?: string; applicationId?: string }
  | { type: "media"; requestId: string; media: {
      starting_index: number;
      items: { url: string; type: "image" | "video"; width?: number; height?: number; alt?: string }[];
    } }
  | { type: "activityInvite" | "partyInvite"; requestId: string }
  | { type: "friendInvite"; requestId: string; userId: string; message?: string }
  | { type: "shareLink"; requestId: string; url: string; message: string }
  | { type: "shareContent"; requestId: string; url: string; message: string; content: MainActivityContent }
  | { type: "shareMoment"; requestId: string }
  | { type: "shareCommand"; requestId: string; command: { name: string; options?: { name: string; value: string }[]; content?: string;
      image?: { url: string; width: number; height: number }; buttons?: string[]; launchChannel?: boolean } }
  | { type: "imageUpload"; requestId: string }
  | { type: "purchase"; requestId: string; applicationId: string; skuId: string; testMode: boolean }
  | { type: "dialog"; requestId: string; dialog: {
      type: "alert" | "confirm"; title: string; body?: string; confirm_text: string; cancel_text?: string;
    } };

export interface MainActivityRoom { channelId: string; guildId?: string; instanceId: string }
export type MainActivityEvent = { type: "ready"; room?: MainActivityRoom } |
  { type: "questTimer"; questId: string } | { type: "close"; failure?: { code: number; message: string } } | { type: "resume" | "expand" | "popIn" | "audible" | "silent" | "interactivePip" | "passivePip" | "relaunchApproved" | "inviteSent" | "inviteFailed" } | MainActivityPrompt;
