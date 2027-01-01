import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Anchor, Button, Field, InputWrapper, KeyCombo, Select, Switch, Text, Tooltip, cx, useEscapeLayer, useFieldIds } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { PlusSmallIcon, TrashIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { availableKeybindActions, defaultKeybinds, isBuiltInShortcut, isNavigationShortcut, isTabBinding, navigationShortcut, saveKeybinds, shortcutFromEvent, shortcutInUse, useKeybinds, type Keybind, type KeybindAction } from "@/keybinds";
import { useChannelTabs } from "@/router/channelTabs";
import { Category } from "./ui";
import { VoiceKeybindTarget } from "./VoiceKeybindTarget";

export function Recorder({ binding, onRecord, autoFocus = false }: { binding?: Keybind; onRecord: (shortcut: string) => void; autoFocus?: boolean }) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  function stop() {
    setRecording(false);
    setError("");
  }
  useEscapeLayer(stop, recording);
  function record(event: KeyboardEvent<HTMLButtonElement>) {
    if (!recording) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || ["Shift", "Control", "Meta", "Alt"].includes(event.key)) return;
    const tabs = !!useChannelTabs.getState().treatment;
    const shortcut = navigationShortcut(event.nativeEvent) ?? shortcutFromEvent(event.nativeEvent, tabs);
    if (shortcut == null) {
      setError("Use Ctrl, Command or Alt with another key, or press a function key.");
    } else if (shortcutInUse(shortcut, useKeybinds.getState(), binding)) {
      setError("This shortcut is already in use.");
    } else {
      stop();
      onRecord(shortcut);
    }
  }
  function toggle() {
    if (recording) return stop();
    button.current?.focus();
    setRecording(true);
  }
  return <div className="settingsKeybindRecorder">
    <InputWrapper className={cx("keybindRecorder", recording && "recording")}>
      <div className={cx("keybindValue", !binding && "empty")} onMouseDown={(event) => event.preventDefault()} onClick={toggle}>
        {binding ? <KeyCombo shortcut={binding.shortcut} /> : t("nWRdnl")}
      </div>
      <Button ref={button} variant={recording ? "critical-secondary" : "secondary"} size="small" autoFocus={autoFocus} aria-pressed={recording}
        onClick={toggle} onKeyDown={record} onBlur={stop}>
        {recording ? t("bmOri0") : binding ? t("idFMvH") : t("co3wt9")}
      </Button>
    </InputWrapper>
    {recording && <Text variant="body-xs/normal" color={error ? "text-feedback-critical" : "text-subtle"} role="status">{error || "Press Esc to cancel."}</Text>}
  </div>;
}

const NAVIGATION_HELP = "https://support.discord.com/hc/articles/1500000056121";
export function BuiltInConflict({ shortcut }: { shortcut?: string }) {
  const tabs = useChannelTabs((s) => !!s.treatment);
  if (!shortcut) return null;
  if (isBuiltInShortcut(shortcut, tabs)) return <InlineNotice type="warning">{t("7lQlw3")}</InlineNotice>;
  return isNavigationShortcut(shortcut) ? <InlineNotice type="warning">{tx("MOIaNd", { keyboardNavArticle: NAVIGATION_HELP,
    $link: (text: ReactNode, key: string) => <Anchor key={key} href={NAVIGATION_HELP}>{text}</Anchor> })}</InlineNotice> : null;
}

function KeybindField({ label, children }: { label: string; children: ReactNode }) {
  const ids = useFieldIds();
  return <Field ids={ids} label={label}>{children}</Field>;
}

export function CustomKeybinds() {
  const bindings = useKeybinds();
  const tabs = useChannelTabs((s) => !!s.treatment);
  const keybindActions = availableKeybindActions(tabs);
  const [draft, setDraft] = useState<Pick<Keybind, "action" | "channelId"> | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  function row({ action, channelId }: Pick<Keybind, "action" | "channelId">, index: number, binding?: Keybind) {
    if (!tabs && isTabBinding(action)) return null;
    const selected = keybindActions.find((entry) => entry.value === action);
    const previous = selected ? undefined : defaultKeybinds.find((entry) => entry.value === action);
    const options = previous ? [...keybindActions, previous] : keybindActions;
    function update(patch: Partial<Keybind>) {
      if (binding) saveKeybinds(bindings.with(index, { ...binding, ...patch }));
      else setDraft({ action, channelId, ...patch });
    }
    function remove() {
      if (binding) saveKeybinds(bindings.toSpliced(index, 1));
      else setDraft(null);
      requestAnimationFrame(() => addButton.current?.focus());
    }
    return <div className="settingsKeybindRow" key={index}>
      <BuiltInConflict shortcut={binding?.shortcut} />
      <div className="settingsKeybindAction"><KeybindField label={t("XH5b12")}>
        <Select<KeybindAction> aria-label={t("XH5b12")} options={options} value={action}
          onChange={(value) => { if (value !== action) update({ action: value, channelId: undefined }); }} />
      </KeybindField></div>
      <div className="settingsKeybindControl"><KeybindField label={t("1La4tC")}>
        <Recorder binding={binding} autoFocus={!binding} onRecord={(shortcut) => {
          if (binding) update({ shortcut });
          else {
            saveKeybinds([...bindings, { action, channelId, shortcut, enabled: true }]);
            setDraft(null);
          }
        }} />
      </KeybindField></div>
      <div className="settingsKeybindButtons">
        <Tooltip text={t("qEHmmB")}><Button variant="icon-only" icon={TrashIcon} aria-label={t("qEHmmB")} onClick={remove} /></Tooltip>
        {binding && <Tooltip text={t(binding.enabled ? "pNYGbx" : "51DGkH")}>
          <span><Switch checked={binding.enabled} aria-label={t(binding.enabled ? "myr/Y0" : "lYhtPO", { actionName: selected?.label ?? previous?.label })}
            onChange={(enabled) => update({ enabled })} /></span>
        </Tooltip>}
      </div>
      {selected?.description && <Text variant="body-xs/normal" color="text-subtle" className="settingsKeybindHint">{t(selected.description)}</Text>}
      {action === "switchVoice" && <VoiceKeybindTarget id={channelId} onSelect={(id) => update({ channelId: id })} />}
    </div>;
  }
  return <Category title={t("069nVT")} subtitle={t("T4LZVL")} id="keybinds" decoration={
    <Button ref={addButton} variant="secondary" icon={PlusSmallIcon} disabled={draft != null}
      onClick={() => setDraft({ action: "unassigned" })}>{t("zk6Xbs")}</Button>}>
    <InlineNotice>{t("5pkmHa")}</InlineNotice>
    {draft || bindings.some((b) => tabs || !isTabBinding(b.action)) ? <div className="settingsKeybinds">
      {bindings.map((binding, i) => row(binding, i, binding))}
      {draft != null && row(draft, bindings.length)}
    </div> : <Text variant="body-sm/normal" color="text-subtle">{t("vyYgWp")}</Text>}
  </Category>;
}
