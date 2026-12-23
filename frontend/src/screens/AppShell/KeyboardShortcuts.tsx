import { useEffect, useRef, useState } from "react";
import { Heading, KeyCombo, Modal, Text } from "@/components/common";
import { WindowImage } from "@/components/common/WindowImage";
import { ArrowLargeDownIcon, ArrowLargeLeftIcon, ArrowLargeRightIcon, ArrowLargeUpIcon } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import { defaultKeybinds, isTabBinding, keybindActions, resolveKeybind, shortcutFromEvent, tabShortcuts, useKeybinds } from "@/keybinds";
import { useChannelTabs } from "@/router/channelTabs";
import { isMock } from "@/platform/native";
import { isSoundDisabled } from "@/stores/notifications";
import { refreshed } from "@/stores/copyRefresh";
import { assetURL } from "@/utils";
import { messageShortcuts } from "@/views/chat/message/keyboard";
import { voiceRecordingEnabled } from "@/views/composer/voiceDraft";
import { RagingDemon, useRagingDemon } from "./RagingDemon";
import "./keyboardShortcuts.css";

type Preset = (typeof defaultKeybinds)[number]["value"];
const actionsByName = Object.fromEntries(defaultKeybinds.map((entry) => [entry.value, entry])) as {
  [Entry in (typeof defaultKeybinds)[number] as Entry["value"]]: Entry;
};
const customLabels = Object.fromEntries([...defaultKeybinds, ...keybindActions].map((entry) => [entry.value, entry])) as {
  [Entry in (typeof defaultKeybinds | typeof keybindActions)[number] as Entry["value"]]: Entry;
};
type Row = Preset | "demon" | "focusText" | readonly [MessageKey, ...Preset[]];
const groups: readonly { title: MessageKey; rows: Row[] }[] = [
  { title: "yGE+jg", rows: [
    ["bx4Uyz", "previousServer", "nextServer"], ["+Wem6h", "previousChannel", "nextChannel"], ["+2fcdz", "back", "forward"],
    ["eVmj1H", "previousUnread", "nextUnread"], ["EcqS7Y", "previousMention", "nextMention"],
    "toggleServer", ["yYsRlD", "switcher"], "createServer",
  ] },
  { title: "bI8F5u", rows: ["mute", "deafen", "answerCall", ["IcEW06", "readChannel"], "startCall", "soundboard", "returnToVoice"] },
  { title: "hDhbb3", rows: [
    "readServer", "readChannel", "createGroup", "createThread", "pins", "inbox", "readTop", "members", "emoji", "gif", "sticker",
    ["L3RYYJ", "pageUp", "pageDown"], "firstUnread", "focusText", "recordVoice", "upload", "copyChannel",
  ] },
  { title: "cBdwqs", rows: ["help", "searchChannel", "search", "contextMenu", "demon", "settings", "breathingBreak"] },
];

const arrows = [
  { key: "ArrowLeft", label: "xFjIVC", sprite: "574907598f87a615.svg", sound: "585effa1b1c0adb6.mp3", Icon: ArrowLargeLeftIcon },
  { key: "ArrowDown", label: "a+iRlH", sprite: "0a9fe5975bf11d56.svg", sound: "c51fe62d8439bbb5.mp3", Icon: ArrowLargeDownIcon },
  { key: "ArrowUp", label: "HxzHDb", sprite: "1930678cb18a10c6.svg", sound: "7d9fdcf720530f49.mp3", Icon: ArrowLargeUpIcon },
  { key: "ArrowRight", label: "BT3jf/", sprite: "600de8edafaf94b2.svg", sound: "812a423084f53b4e.mp3", Icon: ArrowLargeRightIcon },
] as const;

function ArrowKeys({ onClose }: { onClose: () => void }) {
  const keys = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const modal = keys.current?.closest<HTMLElement>('[role="dialog"]');
    const body = modal?.querySelector(".modalBody");
    if (!modal || !body) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const chord = shortcutFromEvent(event);
      if (chord && resolveKeybind(chord, false, useKeybinds.getState()) === "shortcuts") {
        event.preventDefault();
        if (!event.repeat) onClose();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (event.key === "PageUp" || event.key === "PageDown") {
        event.preventDefault();
        body.scrollTop += event.key === "PageDown" ? body.clientHeight : -body.clientHeight;
        return;
      }
      if (modal.ownerDocument.documentElement.classList.contains("keyboard-mode")) return;
      const index = arrows.findIndex(({ key }) => key === event.key);
      if (index < 0) return;
      event.preventDefault();
      if (!event.repeat) keys.current?.querySelectorAll("button")[index]?.click();
    };
    modal.addEventListener("keydown", keydown);
    return () => modal.removeEventListener("keydown", keydown);
  }, [onClose]);
  return <div ref={keys} className="combos-arrows">
    {arrows.map(({ key, label, sprite, sound, Icon }) => <button key={key} type="button" className="wc-focus-ring" aria-label={t(label)}
      onClick={(event) => {
        const button = event.currentTarget;
        if (!document.documentElement.classList.contains("reduce-motion")) {
          button.animate([{ transform: "scale(.86)" }, { transform: "scale(1)" }], 200);
          button.querySelector("img")?.animate([{ transform: "translateY(-50px)" }, { transform: "translateY(-150px)" }], { duration: 200, easing: "steps(2)" });
        }
        if (!isSoundDisabled(`ddr-${key.slice(5).toLowerCase()}`)) {
          new Audio(assetURL(sound)).play().catch((error: unknown) => console.warn("[keybinds] arrow sound failed", error));
        }
      }}>
      {isMock ? <Icon size="md" /> : <WindowImage alt="" src={assetURL(sprite)} />}
    </button>)}
  </div>;
}

function Combo({ label, shortcuts }: { label: string; shortcuts: string[] }) {
  return <div className="combos-item">
    <Text variant="body-sm/normal">{label}</Text>
    <div>{shortcuts.map((shortcut) => <KeyCombo key={shortcut} shortcut={shortcut} />)}</div>
  </div>;
}

export function KeyboardShortcuts({ onClose }: { onClose: () => void }) {
  const bindings = useKeybinds();
  const tabs = useChannelTabs((s) => !!s.treatment);
  const [demon, setDemon] = useState(false);
  useRagingDemon(() => setDemon(true));
  if (demon) return <RagingDemon onClose={onClose} />;
  const custom = bindings.filter(({ enabled, action, channelId }) => enabled && action !== "unassigned" && (action !== "switchVoice" || channelId) && (tabs || !isTabBinding(action)));
  return <Modal onClose={onClose} className="keyboardShortcuts" size="dynamic" aria-label={t("T9DA2K")}
    title={<>{t("1BdUtx")}<KeyCombo shortcut={actionsByName.shortcuts.shortcut} /></>} subtitle={t("2t19lU")}>
    <ArrowKeys onClose={onClose} />
    <section>
      <Heading variant="heading-lg/semibold">{t("5fpmX9")}</Heading>
      <Text variant="body-sm/normal" className="combos-hint">{t("iepGDn")}</Text>
      <div className="combos-grid">{messageShortcuts.map(({ label, shortcut, ...copy }) => <Combo key={label} label={t("next" in copy ? refreshed(label, copy.next) : label)} shortcuts={[shortcut]} />)}</div>
    </section>
    {groups.map(({ title, rows }) => <section key={title}>
      <Heading variant="heading-lg/semibold">{t(title)}</Heading>
      <div className="combos-grid">{rows.map((row) => {
        if (tabs && row === "createGroup" || row === "recordVoice" && !voiceRecordingEnabled()) return null;
        if (row === "demon") return <Combo key={row} label={t("HnNtEI")} shortcuts={["H+H+right+N+K"]} />;
        if (row === "focusText") return <Combo key={row} label={t("rrYBEu")} shortcuts={["any-character"]} />;
        if (typeof row === "string") {
          const entry = actionsByName[row];
          return <Combo key={row} label={entry.label} shortcuts={[entry.shortcut]} />;
        }
        const [label, ...actions] = row;
        return <Combo key={label} label={t(label)} shortcuts={actions.map((action) => actionsByName[action].shortcut)} />;
      })}</div>
    </section>)}
    {tabs && <section>
      <Heading variant="heading-lg/semibold">{t("4nzdSy")}</Heading>
      <div className="combos-grid">{tabShortcuts.map((item) => <Combo key={item.value} label={t(item.label)}
        shortcuts={"reverse" in item ? [item.shortcut, item.reverse] : [item.shortcut]} />)}</div>
    </section>}
    {custom.length > 0 && <section>
      <Heading variant="heading-lg/semibold">{t("069nVT")}</Heading>
      <div className="combos-grid">{custom.map(({ action, shortcut }) =>
        <Combo key={shortcut} label={customLabels[action].label} shortcuts={[shortcut]} />
      )}</div>
    </section>}
  </Modal>;
}
