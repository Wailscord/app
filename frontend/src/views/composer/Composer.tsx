import { lazy, Suspense, useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { ChannelType, type Channel, type SoundboardSound, type User } from "@/discord/types";
import { Button, Heading, Text, cx } from "@/components/common";
import { ComboIndicator } from "@/views/party/ComboIndicator";
import { partyTyped } from "@/views/party/triggers";
import { WindowLaunchIcon } from "@/icons";
import { openContentLink } from "@/markdown/links";
import { isChangelogDM } from "@/stores/changelog";
import { assetURL } from "@/utils/cdn";
import { t } from "@/i18n";
import { getForumParent, isThread, isVoiceChannel } from "@/stores/channel";
import { useFileLimitMB } from "@/views/forum/files";
import { threadClosed, useAccess } from "@/stores/channelAccess";
import { useExperimentBucket } from "@/stores/experiments";
import { threadCreationRights } from "@/views/threads/browser";
import { MemberScreening } from "@/views/guilds/MemberScreening";
import { useChatBanner } from "./ChatBanners";
import { FollowBlocker, LobbyBlocker, useLobbyGate } from "./ChannelBlockers";
import { GuildVerification } from "@/views/guilds/GuildVerification";
import { guildVerification } from "@/stores/guildVerification";
import {
  getChannelMessages,
  getChannel,
  getCurrentUserId,
  getDraft,
  getFriendNickname,
  getTypingUsers,
  getUser,
  isPrivateChannel,
  isSystemDM,
  setDraft,
  setting,
  useUserSetting,
  useCan,
  useCurrentUser,
  useDraft,
  useGuild,
  useMember,
  useRelationship,
  useUser,
  useUserStore,
} from "@/stores";
import { removeRelationship, startTyping, stopTyping } from "@/stores/actions";
import { setReaction } from "@/stores/actions/reactions";
import { showActionError } from "@/views/menus/alert";
import { useScheduledMessages } from "@/stores/scheduledMessages";
import { canPostExpression, canSendSticker, stickerText } from "@/stores/stickerAccess";
import { useHasHook } from "@/extensions/hooks";
import { showToast } from "@/extensions/registry";
import { registerCommandTarget } from "./commandTargets";
import { launcherAllowed, useLaunchedApp } from "./appLauncher";
import { CommandInput } from "./autocomplete/CommandInput";
import type { SlashCommand } from "./autocomplete/commands";
import { isTextCommand, requireBuiltin, typedBuiltin } from "./autocomplete/builtins";
import { loadTypedCommands, typedArgument, useTypedCommands, type TypedCommands } from "./autocomplete/typedCommands";
import { runBuiltin } from "./autocomplete/runBuiltin";
import { ExpressionResults } from "./autocomplete/ExpressionResults";
import { Permissions, displayName, privateChannelName } from "@/utils";
import { useUIState } from "@/views/uiState";
import { isEditableMessage } from "@/views/chat/constants";
import { textShortcut } from "./textShortcuts";
import { useChatPicker, type ChatPicker } from "@/views/chat/emojiPackTarget";
import { ExpressionPicker, type ExpressionView } from "@/views/expression";
import type { AutocompleteAction } from "./autocomplete/Autocomplete";
import type { AutocompleteTrigger } from "./autocomplete/trigger";
import { canInsertSoundmoji, soundmojiText } from "@/views/expression/soundmoji";
import { emojiText, handleInputKey, insertSuggestion, Suggestions, useAutocomplete, useCanSend } from "./MessageInput";
import { CharacterCount, showMessageLimit } from "./MessageLength";
import { AttachButton, ChatButtons } from "./Buttons";
import { useChatBarButtons } from "./chatBar";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { pasteLongText, typedEmoji } from "./content";
import { Editor, type EditorHandle, type EditorProps } from "./editor/Editor";
import { useEntityDrop } from "./entityDrag";
import { sendDroppedFiles, submitDraft, type Expression } from "./submit";
import { openAddPostMedia, postMediaFiles } from "./AddPostMedia";
import { AttachedSticker } from "./AttachedSticker";
import { ReplyBar } from "./ReplyBar";
import { ScheduleBar, scheduledToast } from "./Schedule";
import { focusComposer, registerEditor, useComposerStore } from "./store";
import { VoiceMessage } from "./VoiceMessage";
import { leaveVoiceEditor, useVoiceDraft } from "./voiceDraft";
import { SendWarning } from "./SendWarning";
import { TypingIndicator } from "./TypingIndicator";
import { UploadArea, UploadFeedback, UploadTray, useDragUpload } from "./Uploads";
import "./composer.css";

export interface ComposerProps {
  channel: Channel;
}

interface SendState {
  recipient: User | undefined;
  blocked: boolean;
  disabled: boolean;
  canUseCommands: boolean;
  canLaunch: boolean;
  legacy: boolean;
  canAttach: boolean;
  maxMB: number;
  canCreateThread: boolean;
  maxLength: number;
  placeholder: string;
  placeholderName: string;
  ariaLabel: string;
}

function useSendState(channel: Channel): SendState {
  const recipient = useUser(channel.type === 1 ? (channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id) : null);
  const relationship = useRelationship(recipient?.id ?? "");
  const me = useCurrentUser();
  const guild = useGuild(channel.guild_id);
  const blocked = recipient != null && relationship?.type === 2;
  const canSend = useCanSend(channel);
  const closed = useAccess(() => threadClosed(channel));
  const canUseCommands = useCan(Permissions.VIEW_CHANNEL | Permissions.USE_APPLICATION_COMMANDS, channel);
  const canLaunch = useAccess(() => launcherAllowed(channel));
  const legacy = useUserSetting(() => setting("textAndImages", "useLegacyChatInput") === true);
  const replying = useUIState((s) => !!s.replies[channel.id]);
  const scheduling = useScheduledMessages((s) => s.drafts.has(channel.id));
  const canAttach = useCan(Permissions.ATTACH_FILES, channel);
  const canCreateThread = useAccess(() => !!threadCreationRights(channel));
  const forumPost = useAccess(() => !!getForumParent(channel));
  const interactive = !legacy && !replying && !scheduling;
  let name = channel.name ?? "";
  if (channel.type === 1) name = displayName(recipient, null, relationship);
  else if (channel.type === 3) {
    const recipients = channel.recipients ?? channel.recipient_ids?.map((id) => getUser(id)).filter((u) => u != null) ?? [];
    name = privateChannelName(channel, recipients, getFriendNickname);
  }
  const placeholderName = channel.type === 1 ? `@${name}` : isThread(channel) ? `"${name}"` : channel.type === 3 || isVoiceChannel(channel) ? name : `#${name}`;
  return {
    recipient,
    blocked,
    disabled: !canSend || closed,
    canUseCommands: interactive && (isPrivateChannel(channel) || canUseCommands),
    canLaunch: interactive && canLaunch,
    legacy,
    canAttach: isPrivateChannel(channel) || canAttach,
    maxMB: useFileLimitMB(me?.premium_type, guild),
    canCreateThread,
    maxLength: messageLengthLimit(me?.premium_type),
    placeholderName,
    placeholder: forumPost ? t("Y6qWLc", { channel: placeholderName }) : t(channel.type === ChannelType.DM ? "4c+CAx" : "8lzR/R", { channel: placeholderName }),
    ariaLabel: t(forumPost ? "KffKoR" : isThread(channel) ? "UZIMWS" : channel.type === ChannelType.DM ? "fqOxbV" : "ih7ZSA",
      { channel: name }),
  };
}

function editLastMessage(channelId: string) {
  const me = getCurrentUserId();
  const last = getChannelMessages(channelId).messages.findLast((m) => m.author.id === me && isEditableMessage(m));
  if (last != null) useUIState.getState().setEditing(channelId, last.id);
}

function handleIdleKey(e: KeyboardEvent<HTMLElement>, channelId: string, value: string, replying: boolean) {
  if (e.defaultPrevented || e.altKey || e.shiftKey) return;
  if (e.key === "ArrowUp" && !value) {
    e.preventDefault();
    editLastMessage(channelId);
  } else if (e.key === "Escape" && replying) {
    e.preventDefault();
    useUIState.getState().setReply(channelId, undefined);
  }
}

export function Composer({ channel }: ComposerProps) {
  const me = useCurrentUser();
  const member = useMember(channel.guild_id, me?.id);
  const verification = useAccess(() => guildVerification(channel.guild_id));
  const official = useUserStore(() => isSystemDM(channel));
  const news = useGuild(channel.guild_id)?.features.includes("NEWS") === true;
  const canSend = useCan(Permissions.SEND_MESSAGES, channel), lobby = useLobbyGate(channel);
  const banner = useChatBanner(channel);
  const follow = channel.type === ChannelType.GUILD_ANNOUNCEMENT && news && !canSend;
  if (member?.pending) return <MemberScreening key={`${member.guild_id}:${me?.id}`} guildId={member.guild_id} />;
  if (verification && channel.guild_id) return <GuildVerification key={`${channel.guild_id}:${me?.id}`} guildId={channel.guild_id} block={verification} />;
  if (follow) return <FollowBlocker key={channel.id} channel={channel} />;
  if (lobby !== null && canSend) return <LobbyBlocker gate={lobby} />;
  if (official) return <OfficialNotice changelog={isChangelogDM(channel)} />;
  if (banner) return banner;
  return <ChannelComposer key={channel.id} channel={channel} />;
}

function useCommandSelection(channel: Channel, state: SendState) {
  const editor = useRef<EditorHandle>(null);
  const setEditorRef = useCallback((h: EditorHandle | null) => {
    editor.current = h;
    registerEditor(channel.id, h);
  }, [channel.id]);
  useLayoutEffect(() => {
    if (useUIState.getState().replies[channel.id]) editor.current?.focus();
  }, [channel.id]);
  const [focused, setFocused] = useState(false);
  const [command, setCommand] = useState<SlashCommand | null>(null);
  const [argument, setArgument] = useState("");
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (!command && restoreFocus.current) {
      restoreFocus.current = false;
      editor.current?.focus();
    }
  }, [command]);
  const closeCommand = () => {
    restoreFocus.current = true;
    setCommand(null);
  };
  const onUseApps = () => {
    const draft = getDraft(channel.id);
    editor.current?.insert("/", [0, draft.match(/^\s*\//)?.[0].length ?? 0]);
  };
  const selectCommand = useCallback((next: SlashCommand, typed = "") => {
    setCommand(next);
    setArgument(typed);
    setFocused(false);
    stopTyping(channel.id);
  }, [channel.id]);
  const acceptsCommands = !state.disabled && !state.blocked;
  const { id, guild_id, type } = channel;
  useLayoutEffect(() => {
    if (!acceptsCommands || state.legacy || (command && !command.builtin && !state.canLaunch)) {
      setCommand(null);
      return;
    }
    if (command || !state.canLaunch) return;
    const context = { id, guild_id, type };
    return registerCommandTarget({ channel: context, mentions: state.canUseCommands, select: (next) => selectCommand(next) });
  }, [id, guild_id, type, acceptsCommands, state.canUseCommands, state.canLaunch, state.legacy, command, selectCommand]);
  const openTyped = useCallback((next: SlashCommand, value: string) => {
    setDraft(id, "");
    selectCommand(next, typedArgument(next, value));
  }, [id, selectCommand]);
  return { focused, setFocused, command, argument, openTyped, selectCommand, closeCommand, acceptsCommands, editor, setEditorRef, onUseApps };
}

function useAddFiles(channelId: string, { disabled, blocked, canAttach, maxMB }: SendState) {
  return useCallback((files: File[]) => {
    if (disabled || blocked) return;
    const store = useComposerStore.getState();
    if (!canAttach) store.setUploadIssue(channelId, { message: t("SgmSo9"), retry: false });
    else store.addUploads(channelId, files, maxMB);
  }, [channelId, disabled, blocked, canAttach, maxMB]);
}

function attachesSticker(id: string, value: string, trigger?: AutocompleteTrigger) {
  const { uploads, stickers } = useComposerStore.getState();
  if (uploads[id]?.length || stickers[id]) return true;
  return (trigger ? value.slice(0, trigger.start) + value.slice(trigger.end) : value).trim() !== "";
}

function refuseCommand(reason: string) {
  showToast(`${reason} To send it as text, put a space before the slash.`, { kind: "error" });
  return true;
}

function useCommandGuard(channel: Channel, legacy: boolean, value: string, typed: TypedCommands | undefined, open: (command: SlashCommand, value: string) => void) {
  const { id } = channel;
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const guarded = useHasHook("command.typed") && !legacy && /^\/[\p{L}\p{M}\p{N}_-]+(?:\s|$)/u.test(value);
  return !guarded ? undefined : async () => {
    let found = typed;
    try {
      found ??= await loadTypedCommands(channel, value);
    } catch {
      return refuseCommand("The commands didn't load, so nothing was sent.");
    }
    if (!mounted.current || getDraft(id) !== value) return true;
    if (!found) return false;
    const command = found.chosen ?? found.commands[0];
    const busy = !!useUIState.getState().replies[id] || useScheduledMessages.getState().drafts.has(id);
    if (!command.builtin && (busy || !command.available?.())) return refuseCommand(busy ? "Commands don't work in replies and scheduled messages." : "You can't use this command here.");
    open(command, value);
    return true;
  };
}

function useTypedOpening(channel: Channel, { legacy, canLaunch }: SendState, value: string, active: boolean, open: (command: SlashCommand, value: string) => void) {
  const typed = useTypedCommands(channel, active && !legacy ? value : "", canLaunch);
  const chosen = typed?.chosen;
  useLayoutEffect(() => { if (chosen) open(chosen, value); }, [chosen, value, open]);
  return { typed, openCommand: useCommandGuard(channel, legacy, value, typed, open) };
}

function useDraftSubmit(channel: Channel, state: SendState, value: string, command: SlashCommand | null, editor: RefObject<EditorHandle | null>, openCommand?: () => Promise<boolean>) {
  const [sending, setSending] = useState(false);
  const typed = state.legacy ? typedBuiltin(value) : undefined;
  const gifQuery = typed?.name === "gif" && /^\s*\/gif\s/i.test(value) ? typed.argument : null;
  const doSubmit = async (expression?: Expression, trigger?: AutocompleteTrigger, placed = false) => {
    if (state.disabled || state.blocked || command || sending) return;
    const sticker = expression && "sticker" in expression;
    if (sticker && !canSendSticker(channel.id, expression.sticker) && stickerText(channel.id, expression.sticker) === undefined) return;
    if (sticker && attachesSticker(channel.id, value, trigger)) {
      useComposerStore.getState().attachSticker(channel.id, expression.sticker);
      if (trigger) editor.current?.insert("", [trigger.start, trigger.end]);
      editor.current?.focus();
      return;
    }
    const field = trigger && editor.current?.element();
    if (trigger && (!field || getDraft(channel.id) !== value || setting("textAndImages", "includeStickersInAutocomplete") === false)) return;
    if (!expression && value.length > state.maxLength) {
      showMessageLimit(channel, value.length, state.maxLength, state.canAttach);
      return;
    }
    if (openCommand && !expression) {
      setSending(true);
      const opened = await openCommand().finally(() => setSending(false));
      if (opened) return;
    }
    const media = expression || placed ? undefined : postMediaFiles(channel);
    if (media) return openAddPostMedia(channel, media, () => void doSubmit(undefined, undefined, true));
    const { drafts } = useScheduledMessages.getState();
    const shortcut = expression || drafts.has(channel.id) || useComposerStore.getState().uploads[channel.id]?.length || useComposerStore.getState().stickers[channel.id] ? undefined : textShortcut(channel, value.trim());
    const current = () => drafts === useScheduledMessages.getState().drafts;
    const legacySend = gifQuery != null && expression && "gif" in expression;
    const waitForResult = legacySend || typed?.name === "nick" || sticker;
    try {
      if (waitForResult) setSending(true);
      if (shortcut) {
        setDraft(channel.id, "");
        return await shortcut();
      }
      if (legacySend) requireBuiltin(channel, "gif");
      if (typed?.name === "nick" && !expression) {
        await runBuiltin(channel, "nick", [{ type: 3, name: "new_nick", value: typed.argument }]);
      } else {
        const clearTrigger = () => {
          if (trigger && field && editor.current?.element() === field && getDraft(channel.id) === value) editor.current.insert("", [trigger.start, trigger.end]);
        };
        const scheduled = await submitDraft(channel, expression, clearTrigger);
        if (!current() || scheduled === false) return;
        if (typeof scheduled === "string") scheduledToast(scheduled);
        clearTrigger();
        if (!legacySend) return;
      }
      if (current() && getDraft(channel.id) === value) setDraft(channel.id, "");
    } catch (reason) {
      if (current()) showToast(reason instanceof Error ? reason.message : t("+gWbn7"), { kind: "error" });
    } finally {
      if (waitForResult) setSending(false);
    }
  };
  return { doSubmit, gifQuery, sending };
}

function noteTyping(channelId: string, previous: string, next: string, field: HTMLElement | null | undefined) {
  if (next === "") return stopTyping(channelId);
  if (next.startsWith("/") || next.length <= previous.length) return;
  startTyping(channelId, getTypingUsers(channelId).length);
  partyTyped(channelId, field);
}

function TimeHint({ invalid }: { invalid: boolean }) {
  return <div className="timeHint">
    <Text variant="body-xs/semibold" color="text-strong">{t("4VDCG0")}</Text>
    <Text variant="body-xs/medium" color={invalid ? "text-feedback-critical" : "text-muted"}>{t(invalid ? "qNorwt" : "260qZS")}</Text>
  </div>;
}

function useLengthLimit(value: string, { maxLength, legacy }: SendState, editor: RefObject<EditorHandle | null>) {
  const remaining = maxLength - value.length;
  const overflow = useExperimentBucket("2026-10-composer-character-limit-overflow") === 1 && remaining < 0 && !legacy;
  return { remaining, overflow, selectOverflow: overflow ? () => editor.current?.selectOverflow?.() : undefined };
}

function useComposerEditor(channel: Channel, state: SendState) {
  const value = useDraft(channel.id);
  const [caret, setCaret] = useState(value.length);
  const { focused, setFocused, command, argument, openTyped, selectCommand, closeCommand, acceptsCommands, editor, setEditorRef, onUseApps } = useCommandSelection(channel, state);
  const reply = useUIState((s) => s.replies[channel.id]);
  const editing = command == null && acceptsCommands;
  const active = focused && editing;
  const { typed, openCommand } = useTypedOpening(channel, state, value, active, openTyped);
  const { doSubmit, gifQuery, sending } = useDraftSubmit(channel, state, value, command, editor, openCommand);
  const { ac, soundmoji } = useAutocomplete(channel, editing ? value : "", caret, active && gifQuery == null, state.canLaunch ? "compose" : "builtins", typed);
  const onChange = (next: string, at: number) => {
    setDraft(channel.id, next);
    setCaret(at);
    noteTyping(channel.id, value, next, editor.current?.element());
  };
  const pick = (action: AutocompleteAction) => {
    if (ac.trigger == null) return;
    if (action.kind === "command") {
      if (!acceptsCommands || (!action.command.builtin && (!state.canLaunch || !action.command.available?.()))) return;
      if (state.legacy) return editor.current?.insert(`/${action.command.name} `, [0, ac.trigger.end]);
      if (typed) return openTyped(action.command, value);
      const suffix = value.slice(ac.trigger.end);
      if (!suffix.trim() || !typedBuiltin(value)) setDraft(channel.id, suffix);
      selectCommand(action.command);
    } else if (action.kind === "sticker") {
      void doSubmit({ sticker: action.sticker }, ac.trigger);
    } else if (action.kind === "react") {
      setDraft(channel.id, "");
      setReaction(action.message, action.emoji).catch(showActionError);
    } else insertSuggestion(editor.current, channel.id, ac.trigger, action);
  };
  const addFiles = useAddFiles(channel.id, state);
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (gifQuery != null && e.key === "Escape") {
      e.preventDefault();
      return onChange("", 0);
    }
    handleInputKey(e, { ac, pick, doSubmit, value, caret });
    handleIdleKey(e, channel.id, value, !!reply);
  };

  const timeHint = ac.trigger?.type === "timestamps" ? <TimeHint invalid={!!ac.trigger.query.trim() && !ac.open} /> : null;
  const { remaining, overflow, selectOverflow } = useLengthLimit(value, state, editor);
  const editorProps: EditorProps = {
    ref: state.disabled ? undefined : setEditorRef,
    value: state.disabled ? "" : value,
    soundmoji,
    resolveEmoji: (name) => typedEmoji(name, channel),
    onChange,
    onCaret: setCaret,
    activeSuggestion: ac.open ? ac.selected : undefined,
    compose: true,
    onKeyDown,
    onPasteFiles: addFiles,
    onPasteText: state.canAttach && !(channel.type === 3 && channel.application_id != null) ? (text) => pasteLongText(text, addFiles) : undefined,
    highlightOverflowAfter: overflow ? state.maxLength : undefined,
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
    placeholder: state.disabled ? t("IYKTTc") : state.placeholder,
    ariaLabel: state.ariaLabel,
    disabled: state.disabled,
    guildId: channel.guild_id ?? null,
  };
  const insertGif = (url: string) => {
    if (command) {
      const next = value ? `${value} ${url}` : url;
      onChange(next, next.length);
      closeCommand();
    } else editor.current?.insert(url, [0, value.length]);
  };
  const suggestions = active && gifQuery != null
    ? <ExpressionResults channel={channel} kind="gif" query={gifQuery} sending={sending} onSelect={doSubmit} onInsertGif={insertGif} onClose={() => onChange("", 0)} />
    : <Suggestions ac={ac} pick={pick} />;
  const sendDisabled = sending || gifQuery != null;
  return { command, argument, closeCommand, onUseApps, editor, editorProps, setEditorRef, suggestions, timeHint, insertGif, remaining, selectOverflow, reply, addFiles, doSubmit, sendDisabled };
}

const AppLauncherPanel = lazy(() => import("./AppLauncherPanel"));

function ChannelComposer({ channel }: ComposerProps) {
  const { id } = channel;
  const draft = useVoiceDraft(s => s.draft?.session.id === id ? s.draft : undefined);
  const reviewing = useRef(false);
  useLayoutEffect(() => () => leaveVoiceEditor(id), [id]);
  useLayoutEffect(() => {
    if (!draft && reviewing.current) focusComposer(id);
    reviewing.current = !!draft;
  }, [draft, id]);
  return draft ? <VoiceMessage channel={channel} draft={draft} /> : <TextComposer channel={channel} />;
}

interface ComposerPickerProps {
  channel: Channel;
  picker: ChatPicker;
  commanding: boolean;
  anchor: RefObject<HTMLFormElement | null>;
  editor: RefObject<EditorHandle | null>;
  onSubmit(expression: Expression): Promise<void>;
}

function ComposerPicker({ channel, picker, commanding, anchor, editor, onSubmit }: ComposerPickerProps) {
  const insertSound = (sound: SoundboardSound) => {
    if (!canInsertSoundmoji(channel.id, sound)) return;
    editor.current?.insert(`${getDraft(channel.id).endsWith(" ") ? "" : " "}${soundmojiText(sound)} `);
  };
  return <ExpressionPicker
    key={picker.initialPackId === null ? "packs" : picker.initialPackId}
    view={picker.view}
    initialPackId={picker.initialPackId}
    emojiOnly={commanding}
    stickersAsText
    guildId={channel.guild_id ?? null}
    channelId={channel.id}
    anchor={anchor}
    onSelectEmoji={(emoji) => editor.current?.insert(emojiText(emoji))}
    onSelectSound={commanding ? undefined : insertSound}
    onSelectGif={(gif, insert, query) => {
      if (!canPostExpression(getChannel(channel.id))) return;
      if (insert) {
        const text = getDraft(channel.id);
        editor.current?.insert(text && !text.endsWith(" ") ? ` ${gif.url}` : gif.url);
      } else {
        void onSubmit({ gif: gif.url, selection: query && gif.id ? { id: gif.id, query } : undefined });
      }
    }}
    onSelectSticker={(sticker) => onSubmit({ sticker })}
    onChangeView={(view) => useComposerStore.getState().togglePicker(channel.id, view)}
    onClose={useComposerStore.getState().closePicker}
  />;
}

function TextComposer({ channel }: ComposerProps) {
  const { id } = channel;
  const state = useSendState(channel);
  const { command, argument, closeCommand, onUseApps, editor, editorProps, setEditorRef, suggestions, timeHint, insertGif, remaining, selectOverflow, reply, addFiles, doSubmit, sendDisabled } = useComposerEditor(channel, state);
  const container = useRef<HTMLDivElement>(null);
  const buttons = useChatBarButtons(container, state.blocked, !!state.recipient?.bot);
  const form = useRef<HTMLFormElement>(null);
  const picker = useChatPicker(channel.id, channel.guild_id, !state.disabled && !state.blocked && !command);
  const launcher = useLaunchedApp(channel.id);
  const sendFiles = useCallback((files: File[]) => void sendDroppedFiles(id, files).catch(showActionError), [id]);
  const acceptsFiles = !command || (command.builtin != null && isTextCommand(command.builtin));
  const dragging = useDragUpload(form, acceptsFiles && !state.disabled && !state.blocked && state.canAttach, addFiles, sendFiles);
  const dropping = useEntityDrop(form, !command && !state.disabled && !state.blocked, id);
  const showCount = !state.disabled && command == null && (remaining <= state.maxLength / 10 || state.maxLength === 4000 && remaining < 2000);
  const scheduled = useScheduledMessages((s) => s.drafts.get(channel.id));
  const [commandBar, setCommandBar] = useState<HTMLElement | null>(null);
  const commanding = command != null && !state.disabled;
  const stacked = commanding || reply != null || scheduled != null || timeHint != null;
  if (state.blocked) return <BlockedNotice userId={state.recipient?.id ?? ""} />;
  return (
    <form ref={form} data-composer-channel={channel.id} className="form formWithLoadedChatInput" onSubmit={(e) => e.preventDefault()}>
      <UploadArea container={form.current?.parentElement ?? null} destination={state.placeholderName} dragging={dragging} />
      <div ref={container} className={cx("channelTextArea channelTextAreaWithTypingIndicator", state.disabled && "channelTextAreaDisabled", showCount && "charCountShowing", (dragging || dropping) && "highlighted")}>
        {stacked && (
          <div className="stackedBars">
            {commanding && <div ref={setCommandBar} />}
            {reply && <ReplyBar channel={channel} reply={reply} />}
            {scheduled != null && <ScheduleBar channelId={channel.id} value={scheduled} />}
            {timeHint}
          </div>
        )}
        {acceptsFiles && <UploadFeedback channelId={channel.id} onRetry={() => void doSubmit()} disabled={state.disabled || !state.canAttach || command != null || remaining < 0} />}
        <div className={cx("scrollableContainer themedBackground", stacked && "hasStackedBar")}>
          {command == null && <AttachedSticker channelId={channel.id} />}
          {acceptsFiles && <UploadTray channelId={channel.id} />}
          <div className={cx("inner", state.disabled && "innerDisabled")}>
            {command != null && !state.disabled && container.current != null
              ? <CommandInput command={command} argument={argument} channel={channel} setEditorRef={setEditorRef} onClose={closeCommand} onInsertGif={insertGif} container={container.current} bar={commandBar} showEmoji={buttons.emoji} />
              : <InputRow channel={channel} state={state} onUpload={addFiles} onUseApps={onUseApps} picker={picker?.view ?? null} buttons={buttons}
                  onSubmit={doSubmit} sendDisabled={sendDisabled} hasText={!!editorProps.value.trim()}>
                  <Editor {...editorProps} />
                </InputRow>}
          </div>
        </div>
        {suggestions}
        {showCount && <CharacterCount remaining={remaining} maximum={state.maxLength} selectOverflow={selectOverflow} />}
      </div>
      <ComboIndicator channelId={id} container={container} />
      <SendWarning channelId={channel.id} anchor={container} />
      <TypingIndicator channelId={channel.id} />
      {launcher && <Suspense fallback={null}><AppLauncherPanel key={launcher.app?.id} request={launcher} anchor={form} /></Suspense>}
      {picker != null && <ComposerPicker channel={channel} picker={picker} commanding={command != null} anchor={form} editor={editor} onSubmit={doSubmit} />}
    </form>
  );
}

interface InputRowProps {
  channel: Channel;
  buttons: ReturnType<typeof useChatBarButtons>;
  state: SendState;
  onUpload(files: File[]): void;
  onUseApps(): void;
  onSubmit(): void;
  sendDisabled: boolean;
  hasText: boolean;
  children: ReactNode;
  picker: ExpressionView | null;
}

function InputRow({ channel, state, children, onUpload, onUseApps, picker, buttons, onSubmit, sendDisabled, hasText }: InputRowProps) {
  const unavailable = useComposerStore((s) => !!s.uploading[channel.id] || (!hasText && !s.uploads[channel.id]?.length));
  const scheduling = useScheduledMessages((s) => s.creating.has(channel.id));
  return <>
    {!state.disabled && <AttachButton channel={channel} canAttach={state.canAttach} canCreateThread={state.canCreateThread}
      onUpload={onUpload} onUseApps={onUseApps} appsButton={buttons.apps} />}
    <div className={cx("textArea textAreaSlate", state.disabled && "textAreaDisabled")}>{children}</div>
    {!state.disabled && <ChatButtons buttons={buttons} active={picker} channel={channel} onToggle={(v) => useComposerStore.getState().togglePicker(channel.id, v)}
      onSubmit={onSubmit} disabled={sendDisabled || unavailable || scheduling} />}
  </>;
}

function ChatBlocker({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return <div className="form formWithLoadedChatInput">
    <div className="chatBlocker">
      <div className="chatBlockerContent">
        {subtitle && <img className="chatBlockerImage" src={assetURL("f13bb5d4ef6ec865.svg")} alt="" />}
        <div className="chatBlockerText">
          <Heading variant="heading-sm/semibold" color="text-default">{title}</Heading>
          {subtitle && <Text variant="body-xs/normal" color="text-muted">{subtitle}</Text>}
        </div>
      </div>
      <div className="chatBlockerButtons">{children}</div>
    </div>
  </div>;
}

function OfficialNotice({ changelog }: { changelog: boolean }) {
  const url = changelog ? "https://discord.com/category/product" : "https://support.discord.com/hc/articles/360036118732";
  return <ChatBlocker title={t("Bt2N7D")} subtitle={t("n/Vzkw")}>
    <Button size="small" variant="secondary" icon={changelog ? WindowLaunchIcon : undefined} onClick={() => openContentLink(url)}>
      {t(changelog ? "+KSnWX" : "hvVgAZ")}
    </Button>
  </ChatBlocker>;
}

function BlockedNotice({ userId }: { userId: string }) {
  return <ChatBlocker title={t("9T6N5/")}>
    <Button size="small" variant="secondary" onClick={() => removeRelationship(userId).catch((err: unknown) => console.error("[composer] unblock failed", err))}>
      {t("XyHpKH")}
    </Button>
  </ChatBlocker>;
}

