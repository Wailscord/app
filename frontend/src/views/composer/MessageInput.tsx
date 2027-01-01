import { useMemo, useState, type KeyboardEvent } from "react";
import { useEscapeLayer } from "@/components/common";
import type { Channel, SoundboardSound } from "@/discord/types";
import { isAndroid, isPhone } from "@/platform/phone";
import { can, isPrivateChannel, isSystemDM } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { guildVerification } from "@/stores/guildVerification";
import { setting, useUserSetting } from "@/stores/userSettings";
import { Permissions } from "@/utils/permissions";
import type { PickedEmoji } from "@/views/expression";
import { Autocomplete, typedResults, useAutocompleteResults, type AutocompleteAction, type AutocompleteResults } from "./autocomplete/Autocomplete";
import { canInsertSoundmoji, soundmojiText, useSoundmojiLibrary, useSoundmojiRendering, useSoundmojiSending } from "@/views/expression/soundmoji";
import { findTrigger, type AutocompleteTrigger } from "./autocomplete/trigger";
import type { TypedCommands } from "./autocomplete/typedCommands";
import type { EditorHandle } from "./editor/Editor";
import { openTimestampEditor } from "./TimestampEditor";
import { codeAt, markdownLeaves } from "./editor/markdown";

export function useCanSend(channel: Channel) {
  return useAccess(() => isPrivateChannel(channel) ? !isSystemDM(channel) :
    !guildVerification(channel.guild_id) && can(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES, channel));
}

function useInputSounds(channelId: string, value: string, enabled: boolean, querying: boolean) {
  const sending = useSoundmojiSending();
  const rendering = useSoundmojiRendering();
  const include = useUserSetting(() => setting("textAndImages", "includeSoundmojiInAutocomplete") !== false);
  const rich = useUserSetting(() => setting("textAndImages", "useLegacyChatInput") !== true && setting("textAndImages", "useRichChatInput") !== false);
  const suggest = enabled && sending && include && querying;
  const decorate = enabled && sending && rendering && rich;
  const leaves = useMemo(() => decorate && value.includes("<sound:") ? markdownLeaves(value) : undefined, [decorate, value]);
  const hasTags = leaves?.some((leaf) => leaf.soundboard);
  const { groups } = useSoundmojiLibrary(suggest || hasTags ? channelId : undefined);
  const sounds = useMemo(() => {
    if (!hasTags || !groups.length) return;
    const index = new Map<string, SoundboardSound>();
    for (const group of groups) for (const sound of group.sounds) index.set(soundmojiText(sound), sound);
    return index;
  }, [hasTags, groups]);
  const soundmoji = useMemo(() => leaves && { channelId, leaves, sounds }, [channelId, leaves, sounds]);
  return { soundmoji, suggestions: suggest ? groups : undefined };
}

export function insertSuggestion(editor: EditorHandle | null, channelId: string, trigger: AutocompleteTrigger, action: AutocompleteAction) {
  if (!editor) return;
  if (action.kind === "soundmoji") {
    if (canInsertSoundmoji(channelId, action.sound)) editor.insert(`${soundmojiText(action.sound)} `, [trigger.start, trigger.end]);
  } else if (action.kind === "timestamp") {
    openTimestampEditor({ timestamp: action.timestamp, inserting: true, onSave: (text) => editor.insert(`${text} `, [trigger.start, trigger.end]) });
  } else if (action.kind === "insert") editor.insert(`${action.text} `, [trigger.start, trigger.end]);
}

export function useAutocomplete(channel: Channel, value: string, caret: number, focused: boolean, mode: "edit" | "text" | "builtins" | "compose" | "forum" | "voiceStatus", typed?: TypedCommands) {
  const commands = mode === "compose" || mode === "builtins";
  const suggest = useUserSetting(() => mode === "compose" && setting("textAndImages", "showCommandSuggestions") !== false);
  const trigger = useMemo((): AutocompleteTrigger | null => {
    if (!focused) return null;
    if (typed) return { type: "commands", query: value.slice(1), start: 0, end: value.length };
    const match = findTrigger(value, caret, suggest ? "suggestions" : commands && "subcommands");
    if (match?.type === "reactions" && !commands) return null;
    return mode === "voiceStatus" && match?.type !== "emojis" ? null : match;
  }, [value, caret, focused, commands, mode, suggest, typed]);
  const manual = trigger?.botId != null || trigger?.type === "commands" && trigger.query === "" && !typed;
  const key = trigger == null ? null : `${channel.id}:${trigger.type}:${trigger.botId ?? ""}:${trigger.start}:${trigger.end}:${trigger.query}`;
  const [focus, setFocus] = useState<{ key: string | null; row?: string; dismissed?: boolean }>();
  if (focus && focus.key !== key) setFocus(undefined);
  const includeStickers = useUserSetting(() => (commands || mode === "forum") && setting("textAndImages", "includeStickersInAutocomplete") !== false);
  const active = focus?.dismissed ? null : trigger;
  const { soundmoji, suggestions } = useInputSounds(channel.id, value, mode !== "voiceStatus", active?.type === "emojis");
  const found = useAutocompleteResults(channel, typed ? null : active, includeStickers, mode === "compose", suggestions, mode === "edit");
  const listed = useMemo(() => typed && typedResults(typed), [typed]);
  const results = typed ? active && listed || null : found;
  const open = results != null && (results.rows.length > 0 || !!results.loading);
  const index = focus?.row == null ? -1 : results?.rows.findIndex((row) => row.key === focus.row) ?? -1;
  const selected = index >= 0 ? index : manual ? undefined : 0;
  const setSelected = (i: number) => setFocus(i < 0 ? undefined : { key, row: results?.rows[i]?.key });
  const ac = { trigger, manual, results, open, selected, setSelected, dismiss: () => setFocus({ key, dismissed: true }) };
  return { ac, soundmoji };
}

interface SuggestionsProps {
  ac: {
    trigger: AutocompleteTrigger | null;
    manual?: boolean;
    results: AutocompleteResults | null;
    open: boolean;
    selected?: number;
    setSelected(index: number): void;
    dismiss(): void;
  };
  pick(action: AutocompleteAction): void;
}

export function Suggestions({ ac, pick }: SuggestionsProps) {
  const { results, selected, setSelected } = ac;
  useEscapeLayer(ac.dismiss, isPhone() && ac.open);
  if (!ac.open || !results) return null;
  return <Autocomplete results={results} selected={selected ?? -1} onHover={(i) => setSelected(ac.manual ? -1 : i)} onSelect={(i) => pick(results.rows[i].action)} />;
}

interface KeyContext extends SuggestionsProps {
  doSubmit?(): void;
  value: string;
  caret: number;
}

type InputKey = Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "shiftKey" | "repeat" | "preventDefault">;

export function handleInputKey(e: InputKey, { ac, pick, doSubmit, value, caret }: KeyContext) {
  if (e.ctrlKey && e.key === "Tab") return;
  if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) return;
  if (isAndroid) doSubmit = undefined;
  if (doSubmit && e.key === "Enter" && e.repeat && !e.shiftKey) return e.preventDefault();
  const rows = ac.results?.rows;
  if (rows?.length) {
    if (e.key === " " && ac.trigger?.type === "commands" && caret === value.length) {
      const query = ac.trigger.query.toLowerCase();
      const match = rows.find(({ action }) => action.kind === "command" && action.command.builtin === query);
      if (match) {
        e.preventDefault();
        return pick(match.action);
      }
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      const current = ac.selected ?? (step > 0 ? -1 : 0);
      return ac.setSelected((current + step + rows.length) % rows.length);
    }
    if (e.key === "Tab" && ac.selected == null) {
      e.preventDefault();
      return ac.setSelected(0);
    }
    if (ac.selected != null && ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab")) {
      e.preventDefault();
      return pick(rows[ac.selected].action);
    }
    if (e.key === "Escape") {
      e.preventDefault();
      return ac.dismiss();
    }
  }
  if (doSubmit && e.key === "Enter" && !e.shiftKey && codeAt(value, caret) !== "block") {
    e.preventDefault();
    doSubmit();
  }
}

export function emojiText(emoji: PickedEmoji) {
  return emoji.id == null ? emoji.name : `<${emoji.animated === true ? "a" : ""}:${emoji.name}:${emoji.id}>`;
}
