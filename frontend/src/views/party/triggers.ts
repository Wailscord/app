import { useEffect, useRef, type RefObject } from "react";
import { useShake } from "@/components/common/Shaker";
import { confettiActive, growCombo, isComboing, partyActive, shakeActive, unlockAchievement, usePartyMode, type ConfettiLocation } from "@/stores/partyMode";
import { comboScore, interpolate, TYPING_LEVELS } from "@/stores/partyRules";
import { on } from "@/stores/dispatcher";
import { isWindowFocused } from "@/stores/readState";
import { isTyping, useTypingStore } from "@/stores/typing";
import { fireConfettiFrom, fireConfetti, RARE_SPRITE } from "./confetti";

let sprite: string | undefined;

function caretPoint(editor: Element | null | undefined) {
  const selection = editor?.ownerDocument.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  const box = range && editor?.contains(range.startContainer) ? range.getBoundingClientRect() : undefined;
  if (box?.height) return box;
  return editor?.getBoundingClientRect();
}

export function partyTyped(channelId: string, editor: Element | null | undefined) {
  if (!partyActive(usePartyMode.getState())) return;
  growCombo(channelId);
  const state = usePartyMode.getState();
  if (!confettiActive(state, "chatInput") || !isComboing(state, state.combos[channelId])) return;
  requestAnimationFrame(() => {
    const box = caretPoint(editor);
    if (box) fireConfetti(box.left, box.top - 16, { sprite, document: editor?.ownerDocument });
  });
}

on("MESSAGE_CREATE_OPTIMISTIC", () => { sprite = Math.random() < 0.05 ? RARE_SPRITE : undefined; });

const useSelfTyping = (channelId: string) => useTypingStore(() => isTyping(channelId));

export function useComboShake(ref: RefObject<HTMLElement | null>, channelId: string) {
  const typing = useSelfTyping(channelId);
  const strength = usePartyMode((s) => {
    const combo = s.combos[channelId];
    return combo && shakeActive(s, "chatInput") && isComboing(s, combo) ? interpolate(comboScore(combo), TYPING_LEVELS) * s.shakeIntensity : 0;
  });
  useShake(ref, typing && strength > 0, strength);
}

export function useVoiceShake(ref: RefObject<HTMLElement | null>, speaking: boolean) {
  const strength = usePartyMode((s) => shakeActive(s, "voiceUser") ? s.shakeIntensity : 0);
  useShake(ref, speaking && strength > 0, strength);
}

export function useConfettiWhen(ref: RefObject<Element | null>, location: ConfettiLocation, on: boolean, times = 1) {
  const was = useRef(on && location === "callTile");
  useEffect(() => {
    if (on && !was.current && isWindowFocused()) {
      const state = usePartyMode.getState();
      if (confettiActive(state, location)) fireConfettiFrom(ref.current, { count: state.confettiCount * times });
    }
    was.current = on;
  }, [ref, location, on, times]);
}

export function useReactionConfetti(ref: RefObject<Element | null>, count: number) {
  const last = useRef(count);
  useEffect(() => {
    const added = count - last.current;
    last.current = count;
    const state = usePartyMode.getState();
    if (added <= 0 || !confettiActive(state, "reaction")) return;
    const { confettiCount } = state;
    fireConfettiFrom(ref.current, { count: Math.min(confettiCount * 2, Math.max(confettiCount / 2, added)) });
  }, [ref, count]);
}

export function drawPrize() {
  if (partyActive(usePartyMode.getState()) && Math.random() < 0.01) unlockAchievement(13);
}
