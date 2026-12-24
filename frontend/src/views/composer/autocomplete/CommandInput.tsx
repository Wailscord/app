import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Clickable, ContextMenu, cx, openContextMenu, Text, useEscapeLayer } from "@/components/common";
import { shakeApp } from "@/components/common/shake";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { CircleXIcon, IdIcon } from "@/icons";
import { usePhone } from "@/platform/phone";
import { isDeveloperMode } from "@/stores/userSettings";
import { copyText } from "@/views/menus/shared";
import { codedLinkSession } from "@/stores/codedLinks";
import { ButtonRow, EmojiButton } from "../Buttons";
import { recordAppCommand } from "@/views/expression/pickerSettings";
import { registerComposerShortcuts, useComposerStore } from "../store";
import { uploadFiles } from "../fileTransfer";
import { executeCommand, type CommandOption, type CommandOptionValue } from "@/stores/actions/composer";
import { typedEmoji } from "../content";
import { Editor, type EditorHandle } from "../editor/Editor";
import { openGroupDMModal } from "@/views/menus/groupDM";
import { scheduledToast } from "../Schedule";
import { submitDraft, type Expression } from "../submit";
import { Autocomplete, optionResults, useAutocompleteResults, type AutocompleteAction } from "./Autocomplete";
import { commandArguments, typedFields, type OptionError, type SlashCommand } from "./commands";
import { requireBuiltin } from "./builtins";
import { ExpressionResults } from "./ExpressionResults";
import { runBuiltin } from "./runBuiltin";
import { allowedFiles, fileTypeError } from "@/discord/uploadInput";
import { openUploadError } from "../uploadErrors";
import { openCommandSchedule } from "./scheduleCommand";
import { useOptionChoices } from "./optionChoices";
import { findTrigger } from "./trigger";

interface CommandInputProps {
  command: SlashCommand;
  argument: string;
  showEmoji: boolean;
  channel: Channel;
  onInsertGif(url: string): void;
  setEditorRef(handle: EditorHandle | null): void;
  container: HTMLElement;
  bar: HTMLElement | null;
  onClose(): void;
}

type Arguments = { files: File[]; options: CommandOptionValue[] };

async function sendApplicationCommand(props: CommandInputProps, args: Arguments, active: () => boolean) {
  const { command, channel } = props;
  const allowed = command.available;
  if (!allowed?.()) throw new Error(t("exOQVY"));
  const attachments = args.files.length ? await uploadFiles(channel, args.files.map(file => ({ file })), "command", {
    signal: codedLinkSession(),
    check() { if (!active() || !allowed()) throw new Error(t("exOQVY")); },
  }) : undefined;
  if (!active()) return;
  await executeCommand(channel, command.root, args.options, { attachments }, () => active() && allowed(), allowed);
  if (active()) recordAppCommand(command.root);
}

function useCommandSubmit(props: CommandInputProps, root: React.RefObject<HTMLDivElement | null>, setError: (error: OptionError) => void) {
  const { command, channel, onClose } = props;
  const [sending, setSending] = useState(false);
  async function deliver(args: Arguments, expression?: Expression) {
    if (sending) return;
    setSending(true);
    const mounted = () => root.current != null;
    const { builtin } = command;
    try {
      if (builtin === "schedule") {
        openCommandSchedule(channel, args.options, {
          active: mounted,
          onSuccess: (timestamp) => { scheduledToast(timestamp); onClose(); },
          onCancel: () => setSending(false),
        });
        return;
      }
      let result;
      if (builtin === "leave") {
        requireBuiltin(channel, builtin);
        const silent = args.options.some((option) => "value" in option && option.value === true);
        openGroupDMModal(channel.id, "leave", silent);
      } else if (builtin === "gif" || builtin === "sticker") {
        if (!expression) throw new Error(t("xi5aah"));
        requireBuiltin(channel, builtin);
        result = await submitDraft(channel, expression, onClose);
      } else if (builtin) {
        result = await runBuiltin(channel, builtin, args.options, onClose);
      } else {
        await sendApplicationCommand(props, args, mounted);
      }
      if (!mounted()) return;
      if (result === false) return setSending(false);
      if (typeof result === "string") scheduledToast(result);
      onClose();
    } catch (err) {
      setError({ name: "", message: err instanceof Error ? err.message : t("+gWbn7") });
      setSending(false);
    }
  }
  return { sending, deliver };
}

function useCommandFields(props: CommandInputProps) {
  const { command, channel, onClose } = props;
  const [typed] = useState(() => typedFields(command, props.argument));
  const [fields, setFields] = useState(() => new Map<string, string | File>(
    command.options.filter((o) => o.required || typed.has(o.name) || (command.builtin && o.type === 3 && command.options.length === 1)).map((o) => [o.name, typed.get(o.name) ?? ""]),
  ));
  const [name, setName] = useState(() => [...typed.keys()].at(-1) ?? fields.keys().next().value ?? "");
  const [query, setQuery] = useState(typed.get("") ?? "");
  const [error, setError] = useState<OptionError | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const resolve = useRef<(name: string, label: string) => string | number | undefined>(undefined);
  const { sending, deliver } = useCommandSubmit(props, root, setError);
  const shown = command.options.filter((o) => fields.has(o.name));
  const active = shown.find((o) => o.name === name);
  const value = fields.get(name) ?? query;

  function focusField(field: string) {
    root.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(field)}"] :is([role=textbox], .attachmentFilename)`)?.focus();
  }
  useLayoutEffect(() => {
    if (!sending) focusField(name);
  }, [name, sending]);

  function update(field: string, next: string | File) {
    setError(null);
    if (!field && typeof next === "string") setQuery(next);
    else setFields((prev) => new Map(prev).set(field, next));
  }
  function move(step: number) {
    const i = active == null ? shown.length : shown.indexOf(active);
    setName(shown[(i + step + shown.length + 1) % (shown.length + 1)]?.name ?? "");
  }
  function backspace() {
    if (active?.type === 11 && value) update(name, "");
    else if (active != null && !active.required && !(command.builtin && command.options.length === 1)) {
      const next = new Map(fields);
      next.delete(name);
      setFields(next);
      setName("");
      setError(null);
    } else if (!shown.length || shown[0] === active) onClose();
    else move(-1);
  }
  function submit(expression?: Expression) {
    const args = commandArguments(command, fields, channel.guild_id, resolve.current);
    if ("message" in args || query.trim() !== "") {
      const problem = "message" in args ? args : { name: "", message: t("xi5aah") };
      setError(problem);
      setName(problem.name);
      focusField(problem.name);
      shakeApp();
      return;
    }
    void deliver(args, expression);
  }
  return { active, backspace, error, fields, focusField, move, name, query, resolve, root, sending, setName, setQuery, shown, submit, update, value };
}

function AttachmentValue({ file, types, disabled, onFocus, onSelect }: {
  types?: readonly string[] | null;
  file: File | string;
  disabled: boolean;
  onFocus(): void;
  onSelect(file: File): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const allowed = allowedFiles(types);
  const select = (chosen: File) => allowed.accepts([chosen.name]) ? onSelect(chosen) : openUploadError(fileTypeError(allowed.label));
  return (
    <>
      <button type="button" className="attachmentFilename" disabled={disabled} onFocus={onFocus} onClick={() => input.current?.click()}
        onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
          const [dropped] = event.dataTransfer.files;
          if (!dropped) return;
          event.preventDefault();
          event.stopPropagation();
          select(dropped);
        }}>
        {typeof file !== "string" ? file.name : allowed.label ? t("JJzx48", { types: allowed.label }) : t("IJyOUf")}
      </button>
      <input ref={input} hidden type="file" accept={allowed.extensions.map((extension) => `.${extension}`).join(",") || undefined} onChange={(e) => {
        const selected = e.target.files?.[0];
        if (selected != null) select(selected);
        e.target.value = "";
      }} />
    </>
  );
}

function CommandEmoji({ channelId, visible }: { channelId: string; visible: boolean }) {
  const active = useComposerStore((s) => s.picker?.channelId === channelId && s.picker.view === "emoji");
  useLayoutEffect(() => {
    const unregister = registerComposerShortcuts(channelId, { emojiOnly: true });
    return () => {
      unregister();
      if (useComposerStore.getState().picker?.channelId === channelId) useComposerStore.setState({ picker: null });
    };
  }, [channelId]);
  return visible ? <EmojiButton active={active} onClick={() => useComposerStore.getState().togglePicker(channelId, "emoji")} /> : null;
}

function useCommandSuggestions({ command, channel }: CommandInputProps, state: ReturnType<typeof useCommandFields>) {
  const { active, fields, name, sending, value } = state;
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(true);
  const [dismissed, setDismissed] = useState(false);
  const [selected, setSelected] = useState(-1);
  const text = typeof value === "string" ? value : "";
  const expression = command.builtin === "gif" || command.builtin === "sticker" ? command.builtin : null;
  const showMenu = !expression && focused && !sending && !dismissed;
  const trigger = useMemo(() => showMenu && active?.type === 3 && !active.choices?.length && !active.autocomplete ? findTrigger(text, caret, false) : null, [active, text, caret, showMenu]);
  const inline = useAutocompleteResults(channel, trigger);
  const { state: remote, resolve } = useOptionChoices(channel, command, fields, active, text);
  state.resolve.current = resolve;
  const options = useMemo(() => showMenu ? optionResults(channel, command, fields, active, text, remote) : null,
    [channel, command, fields, active, text, showMenu, remote?.choices, remote?.failed]);
  const results = inline ?? options;
  const rows = results?.rows;
  const index = selected < 0 || !rows || selected >= rows.length ? 0 : selected;
  useLayoutEffect(() => {
    setSelected(-1);
    setDismissed(false);
  }, [name, text]);
  return { expression, index, results, rows, selected, setCaret, setDismissed, setFocused, setSelected, text, trigger };
}

export function CommandInput(props: CommandInputProps) {
  const { command, channel, onClose, container, setEditorRef } = props;
  const state = useCommandFields(props);
  const { active, backspace, error, fields, focusField, move, name, query, root, sending, setName, setQuery, shown, submit, update, value } = state;
  const { expression, index, results, rows, selected, setCaret, setDismissed, setFocused, setSelected, text, trigger } = useCommandSuggestions(props, state);
  const editor = useRef<EditorHandle>(null);
  useEscapeLayer(() => { if (rows?.length) setDismissed(true); else onClose(); }, usePhone());
  useLayoutEffect(() => { if (text) editor.current?.insert("", [text.length, text.length]); }, []);

  function pick(action: AutocompleteAction) {
    if (action.kind === "option") {
      update(action.option.name, "");
      setQuery("");
      setName(action.option.name);
    } else if (action.kind === "insert" && trigger != null) {
      editor.current?.insert(`${action.text} `, [trigger.start, trigger.end]);
    } else if (action.kind === "choice" || action.kind === "insert") {
      editor.current?.insert(action.text, [0, text.length]);
      move(1);
    }
  }
  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.nativeEvent.isComposing || sending || (e.target instanceof HTMLButtonElement && e.key === "Enter")) return;
    if (e.key === "Tab" && (e.ctrlKey || e.defaultPrevented)) return;
    if (e.key === "Enter" && e.repeat) return e.preventDefault();
    if (expression && (e.key === "Tab" || e.key === "Enter")) return e.preventDefault();
    if (!e.altKey && rows?.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setSelected((index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (rows?.length) setDismissed(true);
      else onClose();
    } else if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
      e.preventDefault();
      if (!e.shiftKey && rows?.length && (e.key === "Tab" || selected >= 0 || active != null || query !== "")) pick(rows[index].action);
      else if (e.key === "Tab") move(e.shiftKey ? -1 : 1);
      else submit();
    } else if (e.key === "Backspace" && (value === "" || active?.type === 11)) {
      e.preventDefault();
      backspace();
    }
  }
  function input(option?: CommandOption) {
    const field = option?.name ?? "";
    const v = fields.get(field) ?? query;
    if (option?.type === 11) return <AttachmentValue file={v} types={option.file_types} disabled={sending} onFocus={() => setName(field)} onSelect={(file) => { update(field, file); move(1); }} />;
    return <Editor ref={!sending && name === field ? (h) => { editor.current = h; setEditorRef(h); } : undefined}
      ariaLabel={option?.name_localized ?? option?.name ?? t("+1H47t")} placeholder="" disabled={sending} guildId={channel.guild_id ?? null}
      resolveEmoji={option?.type === 3 && !option.choices?.length ? (name) => typedEmoji(name, channel) : undefined}
      activeSuggestion={name === field && rows?.length ? index : undefined}
      value={typeof v === "string" ? v : ""} onChange={(next, at) => { update(field, next); setCaret(at); }} onCaret={setCaret}
      onFocus={() => { setName(field); setFocused(true); }} onBlur={() => setFocused(false)} />;
  }
  return <>
    <div className="textArea textAreaSlate">
      <CommandPills command={command} root={root} onKeyDown={onKeyDown} onClose={onClose} sending={sending} shown={shown} error={error} focusField={focusField} input={input} />
    </div>
    <ButtonRow onSubmit={expression ? undefined : submit} disabled={sending}>
      {active?.type === 3 && !active.choices?.length && !active.autocomplete && !sending && <CommandEmoji channelId={channel.id} visible={props.showEmoji} />}
    </ButtonRow>
    {createPortal(<>
      {expression && <ExpressionResults channel={channel} kind={expression} query={text} sending={sending}
        onSelect={submit} onInsertGif={props.onInsertGif} onClose={onClose} />}
      {results != null && (results.rows.length > 0 || results.note != null || results.loading)
        && <Autocomplete results={results} selected={index} onHover={setSelected} onSelect={(i) => pick(results.rows[i].action)} />}
    </>, container)}
    {props.bar && createPortal(<CommandBar command={command} active={active} error={error} onClose={onClose} />, props.bar)}
  </>;
}

function CommandBar({ command, active, error, onClose }: Pick<CommandInputProps, "command" | "onClose"> & { active?: CommandOption; error: OptionError | null }) {
  const id = command.builtin ? undefined : command.root.id;
  return <div className="commandBar" onContextMenu={(event) => {
    event.preventDefault();
    if (id && isDeveloperMode()) openContextMenu(event, (close) => <ContextMenu inline aria-label={t("oJ1Muw")} onClose={close}
      items={[{ type: "item", id: "copy-id", label: t("oJ1Muw"), icon: IdIcon, action: () => copyText(id) }]} />);
  }}>
    <Text tag="span" variant="body-md/semibold" color="text-strong">{active ? active.name_localized ?? active.name : `/${command.displayName}`}</Text>
    {error ? <span role="alert" className="commandErrorText body-sm/normal">{error.message}</span>
      : <span className="commandBarText body-sm/normal">{active ? active.description_localized ?? active.description : command.description}</span>}
    <Clickable className="replyClose" aria-label={t("cpT0Cq")} onClick={onClose}><CircleXIcon size="md" className="replyCloseIcon" /></Clickable>
  </div>;
}

function CommandPills({ command, root, onKeyDown, onClose, sending, shown, error, focusField, input }: {
  command: SlashCommand;
  root: React.RefObject<HTMLDivElement | null>;
  onKeyDown(e: KeyboardEvent<HTMLElement>): void;
  onClose(): void;
  sending: boolean;
  shown: CommandOption[];
  error: OptionError | null;
  focusField(name: string): void;
  input(option?: CommandOption): React.ReactNode;
}) {
  const unset = command.options.length - shown.length;
  const trailing = !unset ? undefined : shown.length ? t("BP8N0K", { count: String(unset) }) : t("lziVC9", { count: unset });
  return (
    <div className="applicationCommand" ref={root} onKeyDown={onKeyDown}>
      <button type="button" className="commandName" onClick={onClose} title={t("4gTnU0")} disabled={sending}>/{command.displayName}</button>
      {shown.map((option) => (
        <div key={option.name} data-field={option.name} className={cx("optionPill", error?.name === option.name && "erroredPill")}>
          <button type="button" tabIndex={-1} className="optionPillKey" title={option.description_localized ?? option.description}
            onClick={() => focusField(option.name)}>{option.name_localized ?? option.name}</button>
          <div className="optionPillValue">{input(option)}</div>
        </div>
      ))}
      {command.builtin !== "gif" && command.builtin !== "sticker" && <div className="commandTail" data-field="" data-trailing={trailing}>{input()}</div>}
    </div>
  );
}
