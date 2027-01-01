import { t, type MessageKey } from "@/i18n";
import { defaultKeybinds, tabShortcuts } from "@/keybinds";
import { refreshed } from "@/stores/copyRefresh";
import { messageShortcuts } from "@/views/chat/message/keyboard";
import { voiceRecordingEnabled } from "@/views/composer/voiceDraft";

type Preset = (typeof defaultKeybinds)[number]["value"];
interface ShortcutRow { label: MessageKey; shortcuts: readonly string[] }
interface ShortcutGroup { title: MessageKey; description?: MessageKey; rows: readonly ShortcutRow[] }

const presets = new Map<string, string>(defaultKeybinds.map(({ value, shortcut }) => [value, shortcut]));

function row(label: MessageKey, ...actions: Preset[]): ShortcutRow {
  return { label, shortcuts: actions.flatMap((action) => presets.get(action) ?? []) };
}

const navigation = [
  row("bx4Uyz", "previousServer", "nextServer"), row("+Wem6h", "previousChannel", "nextChannel"), row("+2fcdz", "back", "forward"),
  row("eVmj1H", "previousUnread", "nextUnread"), row("EcqS7Y", "previousMention", "nextMention"), row("4I3pwW", "returnToVoice"),
  row("Bqss72", "toggleServer"), row("yYsRlD", "switcher"), row("O7ouXO", "createServer"),
];
const dragAndDrop = [
  { label: "Lns0Fc", shortcuts: ["mod+D"] }, { label: "dmMqay", shortcuts: ["up", "down"] },
  { label: "cs/HVH", shortcuts: ["Spacebar", "return"] }, { label: "1ioMJQ", shortcuts: ["esc"] },
] as const;
const voice = [
  row("tL6eVW", "mute"), row("QXe/7T", "deafen"), row("d6UIii", "answerCall"), row("IcEW06", "readChannel"), row("WN2dsS", "startCall"), row("rUK0kk", "soundboard"),
];
const miscellaneous = [
  row("vkGkSn", "help"), row("FJvZ87", "searchChannel", "search"), row("FiWl/T", "contextMenu"), row("3/IlR0", "settings"), row("z9c6mt", "breathingBreak"),
];

function chat(tabs: boolean) {
  return [
    row("UaXAPx", "readServer"), row("5X9vFj", "readChannel"), ...(tabs ? [] : [row("wxQFsl", "createGroup")]), row("ZxGD+G", "createThread"),
    row("C+XV7f", "pins"), row("Q+YV/T", "inbox"), row("YEjV+W", "readTop"), row("AcBI9S", "members"), row("JoxNnl", "emoji"), row("3PHxo8", "gif"),
    row("YFl7eb", "sticker"), row("L3RYYJ", "pageUp", "pageDown"), row("3HAurM", "firstUnread"), { label: "rrYBEu", shortcuts: ["any-character"] } as const,
    ...(voiceRecordingEnabled() ? [row("Wknt9M", "recordVoice")] : []), row("sUJlPL", "upload"), row("A+Fv0R", "copyChannel"),
  ];
}

export function shortcutGroups(tabs: boolean): ShortcutGroup[] {
  return [
    { title: "5fpmX9", description: "iepGDn", rows: messageShortcuts.map(({ label, shortcut, ...copy }) => ({ label: "next" in copy ? refreshed(label, copy.next) : label, shortcuts: [shortcut] })) },
    { title: "yGE+jg", rows: navigation },
    ...(tabs ? [{ title: "4nzdSy" as const, rows: tabShortcuts.map((item) => ({ label: item.label, shortcuts: "reverse" in item ? [item.reverse, item.shortcut] : [item.shortcut] })) }] : []),
    { title: "69j6+4", description: "LBsB0a", rows: dragAndDrop },
    { title: "hDhbb3", rows: chat(tabs) },
    { title: "bI8F5u", rows: voice },
    { title: "cBdwqs", rows: miscellaneous },
  ];
}

export function shortcutLabels(tabs: boolean) {
  return [t("sMWLBj"), ...shortcutGroups(tabs).flatMap(({ rows }) => rows.map(({ label }) => t(label)))];
}
