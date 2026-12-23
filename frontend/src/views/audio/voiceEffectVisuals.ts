import type { VoiceEffectEvent } from "./voiceEffectEvents";

export interface EffectTarget {
  host: HTMLSpanElement;
  sessionId: string;
  name: string;
}

export interface Visual {
  key: number;
  target: EffectTarget;
  emoji: NonNullable<VoiceEffectEvent["emoji"]>;
  kind: "float" | "static" | "basic" | "premium";
  variant: number;
  duration: number;
}

function premiumDuration(id: number) {
  return (id < 5 ? 120 : id < 10 ? 99 : id < 16 ? 110 : 76) * 1000 / 48;
}

interface Reaction {
  target: EffectTarget;
  emoji: string;
}

export function voiceVisuals(guild: boolean, reduced: boolean, render: (visuals: Visual[]) => void,
  announce: (users: EffectTarget[], emojis: string[]) => void) {
  const active = new Map<Visual, ReturnType<typeof setTimeout>>();
  let pending: Reaction[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sequence = 0;

  function flush() {
    const users = new Set<EffectTarget>();
    const emojis = new Set<string>();
    for (const reaction of pending) {
      users.add(reaction.target);
      emojis.add(reaction.emoji);
    }
    pending = [];
    if (users.size) announce([...users], [...emojis]);
  }

  function add(visual: Visual) {
    active.set(visual, setTimeout(() => {
      active.delete(visual);
      render([...active.keys()]);
    }, visual.duration));
  }

  function receive(target: EffectTarget, event: VoiceEffectEvent) {
    const { emoji, animationType, animationId } = event;
    if (!emoji) return;
    if (animationType != null && pending.length < 200) {
      pending.push({ target, emoji: emoji.name });
      clearTimeout(timer);
      timer = setTimeout(flush, 500);
    }
    let tiles = 0, floats = 0;
    for (const visual of active.keys()) {
      if (visual.kind === "float") floats++;
      else if (visual.target === target) {
        if (reduced && animationType != null && animationId != null) {
          clearTimeout(active.get(visual));
          active.delete(visual);
        } else tiles++;
      }
    }
    let changed = false;
    if (guild && !reduced && floats < 50) {
      add({ key: ++sequence, target, emoji, kind: "float", variant: Math.floor(Math.random() * 4), duration: 1400 });
      changed = true;
    }
    if (animationType != null && animationId != null && tiles < 50) {
      const kind = reduced ? "static" : animationType === 0 ? "premium" : "basic";
      const variant = kind !== "premium" ? 0 : animationId >= 0 && animationId < 21 ? animationId : Math.floor(Math.random() * 21);
      const duration = reduced ? 6000 : kind === "premium" ? premiumDuration(variant) : 79000 / 60;
      add({ key: ++sequence, target, emoji, kind, variant, duration });
      changed = true;
    }
    if (changed) render([...active.keys()]);
  }

  function remove(target?: EffectTarget) {
    pending = target ? pending.filter((reaction) => reaction.target !== target) : [];
    if (!pending.length) clearTimeout(timer);
    const before = active.size;
    for (const [visual, timeout] of active) {
      if (!target || target === visual.target) {
        clearTimeout(timeout);
        active.delete(visual);
      }
    }
    if (before !== active.size) render([...active.keys()]);
  }

  return { receive, remove };
}
