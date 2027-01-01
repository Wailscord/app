import { useEffect, useRef, useState } from "react";
import { Heading, KeyCombo, Modal, Text } from "@/components/common";
import { WindowImage } from "@/components/common/WindowImage";
import { ArrowLargeDownIcon, ArrowLargeLeftIcon, ArrowLargeRightIcon, ArrowLargeUpIcon } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import { defaultKeybinds, isTabBinding, keybindActions, resolveKeybind, shortcutFromEvent, useKeybinds } from "@/keybinds";
import { useChannelTabs } from "@/router/channelTabs";
import { isMock } from "@/platform/native";
import { isSoundDisabled } from "@/stores/notifications";
import { assetURL } from "@/utils";
import { shortcutGroups } from "@/views/settings/shortcutGroups";
import { RagingDemon, useRagingDemon } from "./RagingDemon";
import "./keyboardShortcuts.css";

const customLabels = Object.fromEntries([...defaultKeybinds, ...keybindActions].map((entry) => [entry.value, entry])) as {
  [Entry in (typeof defaultKeybinds | typeof keybindActions)[number] as Entry["value"]]: Entry;
};
const order: readonly MessageKey[] = ["5fpmX9", "yGE+jg", "4nzdSy", "bI8F5u", "hDhbb3", "cBdwqs"];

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

function Combo({ label, shortcuts }: { label: string; shortcuts: readonly string[] }) {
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
  const groups = shortcutGroups(tabs);
  const custom = bindings.filter(({ enabled, action, channelId }) => enabled && action !== "unassigned" && (action !== "switchVoice" || channelId) && (tabs || !isTabBinding(action)));
  return <Modal onClose={onClose} className="keyboardShortcuts" size="dynamic" aria-label={t("T9DA2K")}
    title={<>{t("1BdUtx")}<KeyCombo shortcut="mod+/" /></>} subtitle={t("2t19lU")}>
    <ArrowKeys onClose={onClose} />
    {order.map((key) => {
      const group = groups.find(({ title }) => title === key);
      return group && <section key={key}>
        <Heading variant="heading-lg/semibold">{t(key)}</Heading>
        {group.description && <Text variant="body-sm/normal" className="combos-hint">{t(group.description)}</Text>}
        <div className="combos-grid">
          {group.rows.map(({ label, shortcuts }) => <Combo key={label} label={t(label)} shortcuts={shortcuts} />)}
          {key === "cBdwqs" && <Combo label={t("HnNtEI")} shortcuts={["H+H+right+N+K"]} />}
        </div>
      </section>;
    })}
    {custom.length > 0 && <section>
      <Heading variant="heading-lg/semibold">{t("069nVT")}</Heading>
      <div className="combos-grid">{custom.map(({ action, shortcut }) =>
        <Combo key={shortcut} label={customLabels[action].label} shortcuts={[shortcut]} />
      )}</div>
    </section>}
  </Modal>;
}
