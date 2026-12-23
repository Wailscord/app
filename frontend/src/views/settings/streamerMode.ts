import { create } from "zustand";
import { t } from "@/i18n";
import type { StreamTools } from "@/platform/types";
import { readJSON, writeJSON } from "@/stores/core";
import { getCurrentUserId, useUserStore } from "@/stores/user";

interface StreamerSettings {
  enabled: boolean;
  autoToggle: boolean;
  hidePersonalInformation: boolean;
  hideInstantInvites: boolean;
  disableSounds: boolean;
  disableNotifications: boolean;
}

const defaults: StreamerSettings = {
  enabled: false,
  autoToggle: true,
  hidePersonalInformation: true,
  hideInstantInvites: true,
  disableSounds: true,
  disableNotifications: true,
};

const key = (id: string) => `StreamerModeStore:${id}`;
let tools: StreamTools = { count: 0, revision: 0 };
let manualEnabled = false;
export const useStreamerMode = create(() => defaults);
export const hidePersonalInformation = (s: StreamerSettings) => s.enabled && s.hidePersonalInformation;
export const hideInstantInvites = (s: StreamerSettings) => s.enabled && s.hideInstantInvites;

function loadSettings(id: string): StreamerSettings {
  const saved = readJSON<StreamerSettings | null>(key(id), null);
  if (saved) return saved;
  const legacy = readJSON<Partial<StreamerSettings> | null>("StreamerModeStore", null);
  if (!legacy) return defaults;
  const settings = { ...defaults, ...legacy };
  writeJSON(key(id), settings);
  globalThis.localStorage.removeItem("StreamerModeStore");
  return settings;
}

useUserStore.subscribe(({ currentUserId: id }, previous) => {
  if (id === previous.currentUserId) return;
  const settings = id == null ? defaults : loadSettings(id);
  manualEnabled = settings.enabled;
  const detected = settings.autoToggle && tools.count > 0;
  useStreamerMode.setState(detected ? { ...settings, enabled: true } : settings, true);
});

export function setStreamerMode(patch: Partial<StreamerSettings>): void {
  const id = getCurrentUserId();
  if (id == null) return;
  const next = { ...useStreamerMode.getState(), ...patch };
  if (patch.enabled != null || !next.autoToggle) manualEnabled = next.enabled;
  useStreamerMode.setState(next, true);
  writeJSON(key(id), { ...next, enabled: manualEnabled });
}

export function recordStreamTools(sample: StreamTools): void {
  if (sample.revision <= tools.revision) return;
  const changed = tools.count !== sample.count;
  tools = sample;
  if (!changed || !useStreamerMode.getState().autoToggle) return;
  if (sample.count > 0 || getCurrentUserId() == null) useStreamerMode.setState({ enabled: sample.count > 0 });
  else setStreamerMode({ enabled: false });
}

const instantInvite = /(?<![\w./-])(?:(?:(?:https?|discord):\/\/)?(?:(?:www|canary|ptb)\.)?(?:discord\.gg\/|discord(?:app)?\.com\/invite\/)|discord:\/\/(?:-\/)?invite\/)[\w-]+(?:[/?#][^\s<>()]*)?/;
const hubInvite = /(?<![\w./@-])(?:(?:https?:\/\/)?(?:(?:www\.)?discord(?:app)?\.com|(?:canary|ptb)\.discord\.com)\/|discord:\/\/(?:-?\/)?|wailscord:\/\/-\/)member-verification-for-hub\/\d{1,20}\/[\w-]{1,128}\/?(?=$|[\s?#<>()\[\]{}"'`*|~,;:!]|\.(?![\w-]))(?:[?#][^\s<>()]*)?/;
const INVITE = new RegExp(`${instantInvite.source}|${hubInvite.source}`, "gi");

export function containsInvite(text: string): boolean {
  return text.search(INVITE) !== -1;
}

export function redactInvites(text: string): string {
  return text.replaceAll(INVITE, () => `[${t("qreV25")}]`);
}
