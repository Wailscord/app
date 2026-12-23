import { api } from "./actions/messages";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";

export const tutorialTips = {
  "voice-conversations": [],
  "writing-messages": ["voice-conversations"],
  "direct-messages": [],
  "create-first-server": [],
  "organize-by-topic": [],
  "instant-invite": ["organize-by-topic"],
  "whos-online": ["instant-invite"],
  "server-settings": ["instant-invite"],
  "friends-list": ["instant-invite"],
  "create-more-servers": ["server-settings"],
} satisfies Record<string, string[]>;
export type TutorialTip = keyof typeof tutorialTips;

export const useTutorial = defineStore(() => ({ v: 0, suppressed: true, confirmed: new Set<string>() }));

on<{ tutorial?: { indicators_suppressed: boolean; indicators_confirmed: string[] } | null }>("READY", ({ tutorial }) => {
  useTutorial.setState({ suppressed: tutorial?.indicators_suppressed ?? true, confirmed: new Set(tutorial?.indicators_confirmed) });
});

export function tutorialTipShown(tip: TutorialTip) {
  const { suppressed, confirmed } = useTutorial.getState();
  return !suppressed && !confirmed.has(tip) && tutorialTips[tip].every((id) => confirmed.has(id));
}

export function passTutorialTip(tip: TutorialTip) {
  useTutorial.getState().confirmed.add(tip);
  touch(useTutorial);
}

export function confirmTutorialTip(tip: TutorialTip) {
  passTutorialTip(tip);
  return api("PUT", `/tutorial/indicators/${tip}`);
}

export function skipTutorial() {
  useTutorial.setState({ suppressed: true });
  return api("POST", "/tutorial/indicators/suppress");
}
