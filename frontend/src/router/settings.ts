import { testModeRoot } from "./testMode";

type SettingsTarget = { page: string; category?: string; subpage?: string };

const discord: Record<string, SettingsTarget> = {
  account: { page: "account" },
  "account-status": { page: "account", category: "account-standing" },
  "account-standing": { page: "account", subpage: "account-standing" },
  "account/account-standing": { page: "account", subpage: "account-standing" },
  "account/mfa": { page: "account", subpage: "mfa" },
  "profile-customization": { page: "profiles" },
  "content-and-social": { page: "messaging-permissions" },
  "connected-games": { page: "messaging-permissions", category: "connected-games" },
  "content-and-social/connected-games": { page: "messaging-permissions", category: "connected-games" },
  "data-and-privacy": { page: "data-privacy" },
  "privacy-and-safety": { page: "data-privacy" },
  "family-center": { page: "account", subpage: "family-center" },
  sessions: { page: "account", subpage: "devices" },
  "authorized-apps": { page: "connected-apps", category: "authorized-apps" },
  connections: { page: "connected-apps", category: "connections" },
  clips: { page: "clips" },
  premium: { page: "nitro" },
  "guild-boosting": { page: "server-boost" },
  subscriptions: { page: "subscriptions" },
  "subscriptions/role-subscriptions": { page: "subscriptions" },
  inventory: { page: "gift-inventory" },
  billing: { page: "billing" },
  appearance: { page: "appearance" },
  accessibility: { page: "accessibility" },
  voice: { page: "voice-video" },
  text: { page: "appearance", category: "messages" },
  notifications: { page: "notifications" },
  emails: { page: "notifications", category: "email" },
  "notifications/emails": { page: "notifications", category: "email" },
  keybinds: { page: "system", category: "keybinds" },
  system: { page: "system" },
  language: { page: "language" },
  windows: { page: "system" },
  linux: { page: "system" },
  "streamer-mode": { page: "appearance", category: "streamer-mode" },
  advanced: { page: "advanced" },
  "activity-privacy": { page: "activity-privacy" },
  "registered-games": { page: "registered-games" },
};

const local: Record<string, SettingsTarget> = {
  "typing-indicator": { page: "appearance", category: "typing-indicator" },
  "notifications-advanced": { page: "notifications", category: "notifications-advanced" },
  "input-mode": { page: "voice-video", category: "input-mode" },
  "profile-privacy": { page: "data-privacy", category: "profile-privacy" },
  camera: { page: "voice-video", category: "camera" },
  "in-app-icon": { page: "appearance", category: "in-app-icon" },
  "audio-screen-reader": { page: "accessibility", category: "audio-screen-reader" },
  "friend-requests": { page: "messaging-permissions", category: "friend-requests" },
  "ignore-block": { page: "messaging-permissions", category: "ignore-block" },
  "direct-messages": { page: "messaging-permissions", category: "direct-messages" },
  "my-account": discord.account,
  "content-social": discord["content-and-social"],
  privacy: discord["data-and-privacy"],
  devices: discord.sessions,
  "premium-guild-subscriptions": discord["guild-boosting"],
  "voice-and-video": discord.voice,
  chat: discord.text,
  "text-and-images": discord.text,
  extensions: { page: "wailscord-extensions" },
  updates: { page: "wailscord-updates" },
};

export const changelogPath = /^\/(?:settings\/)?changelogs(?:\/([^?#]*))?(?:[?#]|$)/;

export function isChangelogDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

export function settingsLinkSection(path: string): string | undefined {
  const release = changelogPath.exec(path);
  if (release) {
    if (path === "/settings/changelogs") return "changelogs";
    return isChangelogDate(release[1]) ? `changelogs/${release[1]}` : undefined;
  }
  const match = /^\/settings\/((?:[A-Za-z0-9_ -]|%20){1,64})(?:\/((?:[A-Za-z0-9_ -]|%20){1,64}))?$/.exec(path);
  if (!match) return;
  const section = normalize(match[1]);
  if (match[2]) {
    const nested = `${section}/${normalize(match[2])}`;
    if (`/settings/${nested}` === testModeRoot) return;
    if (Object.hasOwn(discord, nested)) return nested;
  }
  if (Object.hasOwn(discord, section)) return section;
  if (!/[A-Z_ %]/.test(path)) return path.slice("/settings/".length);
}

function normalize(section: string) {
  return section.toLowerCase().replaceAll(/[_ ]|%20/g, "-");
}

export function resolveSettingsSection(id: string | null, ageSection?: "account-info" | "account-standing" | null): SettingsTarget {
  if (!id) return { page: "account" };
  if (id === "account-status" && ageSection) return { page: "account", category: ageSection };
  if (Object.hasOwn(discord, id)) return { ...discord[id] };
  if (Object.hasOwn(local, id)) return { ...local[id] };
  return { page: id };
}
