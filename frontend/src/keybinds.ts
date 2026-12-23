import { useEffect, useEffectEvent } from "react";
import { create } from "zustand";
import { t, type MessageKey } from "@/i18n";
import { readJSON, writeJSON } from "@/stores/core";
import { getCurrentUserId, useUserStore } from "@/stores/user";

export const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.userAgent);

const headerActions = [
  { value: "searchChannel", label: "Search this channel", shortcut: "mod+F" },
  { value: "search", get label() { return t("FJvZ87"); }, shortcut: "mod+shift+F" },
  { value: "pins", get label() { return t("C+XV7f"); }, shortcut: "mod+P" },
  { value: "inbox", get label() { return t("Q+YV/T"); }, shortcut: "mod+I" },
  { value: "readTop", get label() { return t("YEjV+W"); }, shortcut: "mod+shift+E" },
  { value: "members", get label() { return t("AcBI9S"); }, shortcut: "mod+U" },
  { value: "startCall", get label() { return t("WN2dsS"); }, shortcut: "ctrl+'", aliases: ["ctrl+shift+'"] },
] as const;

type HeaderAction = (typeof headerActions)[number]["value"] | "startSilent" | "searchFilters";
const headerListeners = new Set<(action: HeaderAction) => void>();

export function useHeaderShortcut(handle: (action: HeaderAction) => void) {
  const receive = useEffectEvent(handle);
  useEffect(() => {
    const listener = (action: HeaderAction) => receive(action);
    headerListeners.add(listener);
    return () => { headerListeners.delete(listener); };
  }, []);
}

export function dispatchHeaderShortcut(action: HeaderAction) {
  for (const listener of headerListeners) listener(action);
}

type HistoryAction = "pageUp" | "pageDown" | "firstUnread" | "present";
const historyListeners = new Map<string, (action: HistoryAction) => void>();

export function useHistoryShortcut(channelId: string, handle: (action: HistoryAction) => void) {
  const receive = useEffectEvent(handle);
  useEffect(() => {
    historyListeners.set(channelId, (action) => receive(action));
    return () => { historyListeners.delete(channelId); };
  }, [channelId]);
}

export function dispatchHistoryShortcut(channelId: string, action: HistoryAction) {
  historyListeners.get(channelId)?.(action);
}

export const defaultKeybinds = [
  { value: "switcher", get label() { return t("7P/+qz"); }, shortcut: "mod+K" },
  { value: "settings", get label() { return t("3/IlR0"); }, shortcut: "mod+," },
  { value: "back", get label() { return t("nKDlEt"); }, shortcut: isMac ? "mod+[" : "alt+left" },
  { value: "forward", get label() { return t("DK0FFk"); }, shortcut: isMac ? "mod+]" : "alt+right" },
  { value: "shortcuts", get label() { return t("sMWLBj"); }, shortcut: "mod+/", aliases: ["mod+shift+/"] },
  { value: "previousServer", label: "Previous Server", shortcut: "mod+alt+up", aliases: ["mod+shift+[", "ctrl+shift+Tab"] },
  { value: "nextServer", label: "Next Server", shortcut: "mod+alt+down", aliases: ["mod+shift+]", "ctrl+Tab"] },
  { value: "previousChannel", label: "Previous Channel", shortcut: "alt+up" },
  { value: "nextChannel", label: "Next Channel", shortcut: "alt+down" },
  { value: "previousUnread", label: "Previous Unread Channel", shortcut: "alt+shift+up" },
  { value: "nextUnread", label: "Next Unread Channel", shortcut: "alt+shift+down" },
  { value: "previousMention", label: "Previous Channel with Mentions", shortcut: "mod+alt+shift+up" },
  { value: "nextMention", label: "Next Channel with Mentions", shortcut: "mod+alt+shift+down" },
  { value: "toggleServer", get label() { return t("Bqss72"); }, shortcut: "mod+alt+right" },
  { value: "createServer", get label() { return t("O7ouXO"); }, shortcut: "mod+shift+N" },
  { value: "mute", get label() { return t("tL6eVW"); }, shortcut: "mod+shift+M" },
  { value: "deafen", get label() { return t("QXe/7T"); }, shortcut: "mod+shift+D" },
  { value: "recordVoice", get label() { return t("Wknt9M"); }, shortcut: isMac ? "ctrl+shift+D" : "alt+R" },
  { value: "answerCall", get label() { return t("d6UIii"); }, shortcut: "mod+return" },
  { value: "soundboard", get label() { return t("rUK0kk"); }, shortcut: "mod+shift+B" },
  { value: "returnToVoice", get label() { return t("4I3pwW"); }, shortcut: "mod+alt+left" },
  { value: "readChannel", get label() { return t("5X9vFj"); }, shortcut: "esc", aliases: ["shift+PageDown"] },
  { value: "readServer", get label() { return t("UaXAPx"); }, shortcut: "shift+esc" },
  { value: "createGroup", get label() { return t("wxQFsl"); }, shortcut: "mod+shift+T" },
  { value: "createThread", get label() { return t("ZxGD+G"); }, shortcut: "mod+alt+shift+N" },
  ...headerActions,
  { value: "emoji", get label() { return t("JoxNnl"); }, shortcut: "mod+E" },
  { value: "gif", get label() { return t("3PHxo8"); }, shortcut: "mod+G" },
  { value: "sticker", get label() { return t("YFl7eb"); }, shortcut: "mod+S" },
  { value: "pageUp", label: "Scroll Chat Up", shortcut: "PageUp" },
  { value: "pageDown", label: "Scroll Chat Down", shortcut: "PageDown" },
  { value: "firstUnread", get label() { return t("3HAurM"); }, shortcut: "shift+PageUp" },
  { value: "upload", get label() { return t("sUJlPL"); }, shortcut: "mod+shift+U" },
  { value: "copyChannel", get label() { return t("A+Fv0R"); }, shortcut: "mod+shift+L" },
  { value: "help", get label() { return t("vkGkSn"); }, shortcut: "mod+shift+H", aliases: ["F1"] },
  { value: "contextMenu", get label() { return t("FiWl/T"); }, shortcut: "shift+F10" },
  { value: "breathingBreak", get label() { return t("z9c6mt"); }, shortcut: "mod+alt+shift+W" },
] as const;

function action<V extends string>(value: V, label: MessageKey, description?: MessageKey) {
  return { value, get label() { return t(label); }, description };
}

export const keybindActions = [
  action("unassigned", "0Uh579", "rvlNLv"),
  action("pushToTalk", "Y5lgTP", "wTcBSy"),
  action("pushToTalkPriority", "DkSwJ2", "FhHvWH"),
  action("pushToMute", "hSCRqd", "xtESim"),
  action("vadPriority", "49d6Nd", "rSe8IZ"),
  action("mute", "PlkYKD", "X2fbUm"),
  action("deafen", "NvGq1K", "MjREZV"),
  action("toggleVoiceMode", "Wa5H9S", "snm5YW"),
  action("streamerMode", "BK0Ncc", "YszLLx"),
  action("toggleVoiceChat", "YeqEjm", "desfB4"),
  action("toggleCamera", "hf8JVT", "v1JBtL"),
  action("toggleScreen", "ybdjJD"),
  action("saveClip", "U4URzP", "z3Wbam"),
  action("back", "gRSaOa", "nKDlEt"),
  action("forward", "zOXpjU", "DK0FFk"),
  action("switcher", "6K1f+H"),
  action("newTab", "doJbY+"),
  action("closeTab", "lc2VLy"),
  action("nextTab", "Jr50DK"),
  action("previousTab", "op+V1J"),
  action("switchVoice", "ty7Lxy"),
  action("disconnectVoice", "CV7mT7"),
];

export type KeybindAction = (typeof keybindActions | typeof defaultKeybinds)[number]["value"];
export interface Keybind {
  action: KeybindAction;
  shortcut: string;
  enabled: boolean;
  channelId?: string;
}

export type ZoomAction = "zoomIn" | "zoomOut" | "zoomReset";
export type TabBinding = "newTab" | "closeTab" | "nextTab" | "previousTab";
export type TabShortcut = TabBinding | "reopenTab" | "pinTab" | "jumpTab" | "moveTabLeft" | "moveTabRight";
export type ShortcutAction = Exclude<KeybindAction, "unassigned"> | "jumpServer" | "appDirectory" | "soundboardHold" | TabShortcut | ZoomAction;

export function isTabBinding(action: ShortcutAction | KeybindAction): action is TabBinding {
  return action === "newTab" || action === "closeTab" || action === "nextTab" || action === "previousTab";
}

export const tabShortcuts = [
  { value: "newTab", label: "yAZgxF", shortcut: "mod+T" },
  { value: "closeTab", label: "Zv4BCi", shortcut: "mod+W" },
  { value: "reopenTab", label: "SCHdnZ", shortcut: "mod+shift+T" },
  { value: "pinTab", label: "S59LxB", shortcut: "mod+shift+P" },
  { value: "nextTab", label: "vyFDEI", shortcut: "ctrl+Tab", reverse: "ctrl+shift+Tab" },
  { value: "jumpTab", label: "K8p7An", shortcut: "ctrl+shift+1–9" },
] as const;

const tabPresets = new Map<string, TabShortcut>();
for (const { shortcut, value } of tabShortcuts) {
  if (value === "jumpTab") continue;
  tabPresets.set(shortcut.replace("mod+", "ctrl+"), value);
  if (shortcut.startsWith("mod+")) tabPresets.set(shortcut.replace("mod+", "meta+"), value);
}
tabPresets.set("ctrl+shift+Tab", "previousTab");
tabPresets.set("ctrl+shift+up", "moveTabLeft");
tabPresets.set("ctrl+shift+down", "moveTabRight");
for (let slot = 1; slot <= 9; slot++) tabPresets.set(`ctrl+shift+${slot}`, "jumpTab");
export function isTabShortcut(action: ShortcutAction): action is TabShortcut {
  return isTabBinding(action) || action === "reopenTab" || action === "pinTab" || action === "jumpTab" || action === "moveTabLeft" || action === "moveTabRight";
}

const standardActions = keybindActions.filter(({ value }) => !isTabBinding(value));
export function availableKeybindActions(tabs: boolean) {
  return tabs ? keybindActions : standardActions;
}
const defaultsWithTabs = defaultKeybinds.filter(({ value }) => value !== "createGroup");
export function availablePresets(tabs: boolean) {
  return tabs ? defaultsWithTabs : defaultKeybinds;
}
export type VoiceHoldAction = "pushToTalk" | "pushToTalkPriority" | "vadPriority" | "pushToMute";

export function isVoiceHold(action: ShortcutAction | undefined): action is VoiceHoldAction {
  return action === "pushToTalk" || action === "pushToTalkPriority" || action === "vadPriority" || action === "pushToMute";
}

export function isTalkBinding({ action, enabled }: Keybind) {
  return enabled && (action === "pushToTalk" || action === "pushToTalkPriority");
}

const defaults = new Map<string, ShortcutAction>();

function bind(shortcut: string, action: ShortcutAction) {
  defaults.set(shortcut.replace("mod+", "ctrl+"), action);
  if (shortcut.startsWith("mod+")) defaults.set(shortcut.replace("mod+", "meta+"), action);
}

for (const entry of defaultKeybinds) {
  bind(entry.shortcut, entry.value);
  if ("aliases" in entry) for (const alias of entry.aliases) bind(alias, entry.value);
}
for (let slot = 1; slot <= 9; slot++) bind(`mod+${slot}`, "jumpServer");
bind("mod+=", "zoomIn");
bind("mod+shift+=", "zoomIn");
bind("mod+Plus", "zoomIn");
bind("mod+shift+Plus", "zoomIn");
bind("mod+-", "zoomOut");
bind("mod+0", "zoomReset");
bind("ctrl+meta+A", "appDirectory");

const storageKey = "wailscord:keybinds";
function loadKeybinds(): Keybind[] {
  const account = getCurrentUserId();
  if (!account) return [];
  const scoped = readJSON<unknown>(`${storageKey}:${account}`, null);
  const saved = scoped ?? readJSON<unknown>(storageKey, []);
  if (!Array.isArray(saved)) return [];
  const bindings: Keybind[] = [];
  for (const binding of saved) {
    if (typeof binding?.enabled !== "boolean" || typeof binding.shortcut !== "string" || !binding.shortcut) continue;
    if (binding.action === "switchVoice" && scoped == null) continue;
    if (!keybindActions.some(({ value }) => value === binding.action) && !defaultKeybinds.some(({ value }) => value === binding.action)) continue;
    if (!shortcutInUse(binding.shortcut, bindings, binding)) bindings.push(binding);
  }
  return bindings;
}

export const useKeybinds = create<Keybind[]>(loadKeybinds);
useUserStore.subscribe((next, prev) => {
  if (next.currentUserId !== prev.currentUserId) useKeybinds.setState(loadKeybinds(), true);
});

export function saveKeybinds(bindings: Keybind[]) {
  const account = getCurrentUserId();
  if (!account) return;
  writeJSON(`${storageKey}:${account}`, bindings);
  useKeybinds.setState(bindings, true);
}

export function isBuiltInShortcut(shortcut: string, tabs: boolean): boolean {
  return defaults.has(shortcut) || (tabs && tabPresets.has(shortcut));
}

export function shortcutInUse(shortcut: string, bindings: readonly Keybind[], editing?: Keybind): boolean {
  return bindings.some((b) => b !== editing && b.shortcut === shortcut);
}

type KeyEvent = Pick<KeyboardEvent, "key" | "code" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "isComposing" | "getModifierState">;

const navigationKeys: Readonly<Record<string, string>> = { Tab: "Tab", ArrowDown: "down", ArrowUp: "up", ArrowLeft: "left", ArrowRight: "right", Home: "Home", End: "End" };
const navigationShortcuts = new Set([...Object.values(navigationKeys), "shift+Tab"]);
export const isNavigationShortcut = (shortcut: string) => navigationShortcuts.has(shortcut);

export function navigationShortcut(e: KeyEvent): string | null {
  if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey && e.key !== "Tab" || !Object.hasOwn(navigationKeys, e.key)) return null;
  return `${e.shiftKey ? "shift+" : ""}${navigationKeys[e.key]}`;
}

export function navigationBinding(e: KeyEvent): string | undefined {
  const shortcut = navigationShortcut(e);
  return shortcut && useKeybinds.getState().some((binding) => binding.enabled && binding.shortcut === shortcut) ? shortcut : undefined;
}

export function shortcutFromEvent(e: KeyEvent, tabs = false): string | null {
  if (e.isComposing || e.getModifierState("AltGraph")) return null;
  if (e.key === "Escape") return e.altKey || e.ctrlKey || e.metaKey ? null : e.shiftKey ? "shift+esc" : "esc";
  if (e.key === "Tab") return e.ctrlKey && !e.altKey && !e.metaKey ? (e.shiftKey ? "ctrl+shift+Tab" : "ctrl+Tab") : null;
  if (!e.ctrlKey && !e.metaKey && !e.altKey && !/^(?:F(?:[1-9]|1\d|2[0-4])|PageUp|PageDown)$/.test(e.key)) return null;
  let key = e.key;
  if (/^Arrow(Up|Down|Left|Right)$/.test(key)) key = key.slice(5).toLowerCase();
  else if (key === " ") key = "Space";
  else if (key === "Enter") key = "return";
  else if (tabs && e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey && /^Digit[1-9]$/.test(e.code)) key = e.code.slice(-1);
  else if (key === "+") key = "Plus";
  else if (e.shiftKey && key === "?" && e.code === "Slash") key = "/";
  else if (e.shiftKey && key === '"' && e.code === "Quote") key = "'";
  else if (e.shiftKey && key === "{" && e.code === "BracketLeft") key = "[";
  else if (e.shiftKey && key === "}" && e.code === "BracketRight") key = "]";
  else if (e.altKey && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (key.length === 1) key = key.toUpperCase();
  else if (!/^(F(?:[1-9]|1\d|2[0-4])|Home|End|PageUp|PageDown|Insert|Delete|Backspace)$/.test(key)) return null;
  return `${e.ctrlKey ? "ctrl+" : ""}${e.metaKey ? "meta+" : ""}${e.altKey ? "alt+" : ""}${e.shiftKey ? "shift+" : ""}${key}`;
}

export function clipKeybind(bindings: readonly Keybind[]) {
  const custom = bindings.find((b) => b.action === "saveClip" && b.enabled);
  if (custom) return custom.shortcut;
  return bindings.some((b) => b.action === "saveClip" || b.shortcut === "alt+C") ? undefined : "alt+C";
}

export function resolveKeybind(shortcut: string, editable: boolean, bindings: readonly Keybind[], tabCount = 0): ShortcutAction | undefined {
  const preset = defaults.get(shortcut);
  const own = isBuiltInShortcut(shortcut, tabCount > 0) && bindings.find((b) => b.shortcut === shortcut && b.enabled && b.action !== "unassigned" &&
    (b.action !== "switchVoice" || b.channelId) && (tabCount > 0 || !isTabBinding(b.action)));
  if (own && own.action !== "unassigned") return editable && !isVoiceHold(own.action) ? undefined : own.action;
  if (tabCount) {
    const action = tabPresets.get(shortcut);
    if (action && (preset || !bindings.some((b) => b.shortcut === shortcut))) {
      if (action === "nextTab" || action === "previousTab") return tabCount > 1 ? action : preset;
      if (action === "closeTab" && tabCount === 1) return;
      return action;
    }
  }
  if (preset != null && preset !== "breathingBreak") return editable && preset === "answerCall" ? undefined : preset;
  if (!editable && shortcut === "alt+C" && clipKeybind(bindings) === shortcut) return "saveClip";
  const binding = bindings.find((b) => b.shortcut === shortcut);
  if (!binding && shortcut === "ctrl+`") return "soundboardHold";
  if (!binding) return preset;
  if (!tabCount && isTabBinding(binding.action)) return;
  if (!binding.enabled || binding.action === "unassigned" || (binding.action === "switchVoice" && !binding.channelId)) return;
  return editable && !isVoiceHold(binding.action) ? undefined : binding.action;
}
