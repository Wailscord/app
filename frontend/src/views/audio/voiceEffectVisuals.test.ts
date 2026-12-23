import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { voiceVisuals, type EffectTarget, type Visual } from "./voiceEffectVisuals";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function target(name: string): EffectTarget {
  return { name, sessionId: `session-${name}`, host: {} as HTMLSpanElement };
}

function event(user: EffectTarget, name: string) {
  return { channelId: "call", userId: user.name, sessionId: user.sessionId, emoji: { name, id: "123", animated: true }, animationType: 0, animationId: 0 };
}

it("excludes departed senders from both layers and a pending deduplicated announcement", () => {
  const a = target("A"), b = target("B"), c = target("C");
  const announce = vi.fn();
  let visible: Visual[] = [];
  const effects = voiceVisuals(true, false, (next) => { visible = next; }, announce);
  effects.receive(a, event(a, "one"));
  effects.receive(b, event(b, "two"));
  vi.advanceTimersByTime(300);
  effects.receive(c, event(c, "one"));
  effects.receive(a, event(a, "three"));
  effects.remove(b);
  vi.advanceTimersByTime(499);
  expect(announce).not.toHaveBeenCalled();
  expect(visible.map((v) => v.target)).toEqual([a, a, c, c, a, a]);
  vi.advanceTimersByTime(1);
  expect(announce).toHaveBeenCalledExactlyOnceWith([a, c], ["one", "three"]);
  vi.advanceTimersByTime(900);
  expect(visible.map((v) => v.kind)).toEqual(["premium", "premium", "premium"]);
  effects.receive(c, event(c, "four"));
  effects.remove();
  vi.runAllTimers();
  expect(visible).toEqual([]);
  expect(announce).toHaveBeenCalledTimes(1);
});

it("replaces a reduced-motion reaction without the first expiry clearing its replacement", () => {
  const user = target("A");
  let visible: Visual[] = [];
  const effects = voiceVisuals(true, true, (next) => { visible = next; }, vi.fn());
  effects.receive(user, event(user, "first"));
  vi.advanceTimersByTime(5000);
  effects.receive(user, event(user, "next"));
  effects.receive(user, { ...event(user, "partial"), animationId: undefined });
  vi.advanceTimersByTime(5999);
  expect(visible.map((v) => [v.kind, v.emoji.name])).toEqual([["static", "next"]]);
  vi.advanceTimersByTime(1);
  expect(visible).toEqual([]);
});

it("caps overlapping reactions per tile, not per private call, and restores capacity on expiry", () => {
  const a = target("A"), b = target("B");
  let visible: Visual[] = [];
  const effects = voiceVisuals(false, false, (next) => { visible = next; }, vi.fn());
  for (let i = 0; i < 51; i++) effects.receive(a, { ...event(a, "one"), animationType: 1 });
  effects.receive(b, event(b, "two"));
  expect(visible.filter((v) => v.target === a)).toHaveLength(50);
  expect(visible.filter((v) => v.target === b)).toHaveLength(1);
  vi.advanceTimersByTime(1400);
  effects.receive(a, event(a, "three"));
  expect(visible.map((v) => v.emoji.name)).toEqual(["two", "three"]);
  vi.runAllTimers();
  expect(visible).toEqual([]);
});
