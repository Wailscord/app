import { flushSync } from "react-dom";
import { t } from "@/i18n";
import type { TabShortcut } from "@/keybinds";
import { closeTab, cycleTab, moveTab, pinTab, reopenTab, startTab, switchTab, tabLabel, useChannelTabs } from "@/router/channelTabs";

export function runTabShortcut(action: TabShortcut, chord: string, announce?: (message: string) => void): boolean {
  const { tabs, activeId, recent, treatment } = useChannelTabs.getState();
  if (!treatment || !activeId) return false;
  switch (action) {
    case "newTab": startTab(); break;
    case "closeTab":
      if (tabs.length <= 1) return false;
      closeTab(activeId);
      break;
    case "reopenTab":
      if (!recent.length) return false;
      reopenTab();
      break;
    case "pinTab": pinTab(activeId, !tabs.find((tab) => tab.id === activeId)?.pinned); break;
    case "nextTab": case "previousTab": cycleTab(action === "nextTab" ? 1 : -1); break;
    case "jumpTab": {
      const slot = Number(chord.at(-1));
      const tab = slot === 9 ? tabs.at(-1) : tabs[slot - 1];
      if (!tab) return false;
      switchTab(tab.id);
      break;
    }
    case "moveTabLeft": case "moveTabRight": {
      const focused = document.activeElement?.closest<HTMLElement>("[data-channel-tab-id]");
      const index = tabs.findIndex((tab) => tab.id === focused?.dataset.channelTabId);
      const tab = tabs[index];
      const to = index + (action === "moveTabLeft" ? -1 : 1);
      if (!focused || !tab || tabs[to]?.pinned !== tab.pinned) return false;
      flushSync(() => moveTab(tab.id, to));
      focused.querySelector<HTMLButtonElement>(".ct_button")?.focus();
      announce?.(t("7Hx0g8", { tabName: tabLabel(tab), position: to + 1, count: tabs.length }));
      break;
    }
  }
  return true;
}
