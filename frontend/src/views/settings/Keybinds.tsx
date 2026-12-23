import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Anchor, Button, KeyCombo, Select, Switch, Text, Tooltip, useEscapeLayer } from "@/components/common";
import { KeyboardIcon, PlusSmallIcon, TrashIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { availableKeybindActions, defaultKeybinds, isBuiltInShortcut, isNavigationShortcut, isTabBinding, navigationShortcut, saveKeybinds, shortcutFromEvent, shortcutInUse, useKeybinds, type Keybind, type KeybindAction } from "@/keybinds";
import { useChannelTabs } from "@/router/channelTabs";
import { Category, InlineNotice } from "./ui";
import { VoiceKeybindTarget } from "./VoiceKeybindTarget";

export function Recorder({ binding, onRecord, autoFocus = false }: { binding?: Keybind; onRecord: (shortcut: string) => void; autoFocus?: boolean }) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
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
  return <div className="settingsKeybindRecorder">
    <Button variant={recording ? "critical-secondary" : "secondary"} fullWidth icon={KeyboardIcon} autoFocus={autoFocus}
      aria-label={recording ? t("bmOri0") : binding ? t("idFMvH") : t("co3wt9")} aria-pressed={recording}
      onClick={(event) => {
        if (recording) return stop();
        event.currentTarget.focus();
        setRecording(true);
      }} onKeyDown={record} onBlur={stop}>
      {recording ? "Press a shortcut" : binding ? <KeyCombo shortcut={binding.shortcut} /> :
        <><span className="keybindEmpty">{t("nWRdnl")}</span>{t("co3wt9")}</>}
    </Button>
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
      <div className="settingsKeybindAction">
        <Text variant="body-sm/medium" color="text-strong">{t("XH5b12")}</Text>
        <Select<KeybindAction> aria-label={t("XH5b12")} options={options} value={action}
          onChange={(value) => { if (value !== action) update({ action: value, channelId: undefined }); }} />
      </div>
      <div className="settingsKeybindControl">
        <Text variant="body-sm/medium" color="text-strong">{t("1La4tC")}</Text>
        <div className="settingsKeybindButtons">
          <Recorder binding={binding} autoFocus={!binding} onRecord={(shortcut) => {
            if (binding) update({ shortcut });
            else {
              saveKeybinds([...bindings, { action, channelId, shortcut, enabled: true }]);
              setDraft(null);
            }
          }} />
          <Tooltip text={t("qEHmmB")}><Button variant="icon-only" size="small" icon={TrashIcon} aria-label={t("qEHmmB")} onClick={remove} /></Tooltip>
          {binding && <Tooltip text={t(binding.enabled ? "pNYGbx" : "51DGkH")}>
            <span><Switch checked={binding.enabled} aria-label={t(binding.enabled ? "myr/Y0" : "lYhtPO", { actionName: selected?.label ?? previous?.label })}
              onChange={(enabled) => update({ enabled })} /></span>
          </Tooltip>}
        </div>
      </div>
      <BuiltInConflict shortcut={binding?.shortcut} />
      {selected?.description && <Text variant="body-xs/normal" color="text-subtle">{t(selected.description)}</Text>}
      {action === "switchVoice" && <VoiceKeybindTarget id={channelId} onSelect={(id) => update({ channelId: id })} />}
    </div>;
  }
  return <Category title={t("069nVT")} subtitle={t("T4LZVL")} id="keybinds" badge={
    <Button ref={addButton} className="settingsKeybindAdd" variant="secondary" size="small" icon={PlusSmallIcon} disabled={draft != null}
      onClick={() => setDraft({ action: "unassigned" })}>{t("zk6Xbs")}</Button>}>
    <InlineNotice>{t("5pkmHa")}</InlineNotice>
    <div className="settingsKeybinds">
    {bindings.map((binding, i) => row(binding, i, binding))}
    {draft != null && row(draft, bindings.length)}
    {!bindings.some((b) => tabs || !isTabBinding(b.action)) && !draft && <Text variant="body-sm/normal" color="text-subtle">{t("vyYgWp")}</Text>}
    </div>
  </Category>;
}
