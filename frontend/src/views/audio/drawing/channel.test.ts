import { beforeEach, expect, test, vi } from "vitest";
import type { DrawingEvent, DrawingPoint } from "@/platform/types";
import { DrawingPipe } from "./channel";

const session = vi.hoisted(() => ({ account: "1" }));
vi.mock("@/stores/user", () => ({ getCurrentUserId: () => session.account }));
vi.mock("@/stores/relationship", () => ({ isBlockedOrIgnored: (id: string) => id === "3" }));

const point: DrawingPoint = { strokeId: "1234567812345678", kind: 0, x: .5, y: .25, sequence: 0, width: 1280, height: 720, color: 0xffffff, end: false };
const ready = { status: "ready", epoch: 17 } as const;
beforeEach(() => { session.account = "1"; });

function mount() {
  const abort = new AbortController();
  const pipe = new DrawingPipe("1", abort.signal);
  const events: DrawingEvent[] = [];
  const leave = pipe.observe(() => events.splice(0));
  pipe.subscribe(event => events.push(event));
  pipe.update(ready);
  return { pipe, events, abort, leave };
}

test("one local echo, never an identity override, no duplicate peer echoes", () => {
  const { pipe, events } = mount();
  expect(pipe.send(point)).toBe(false);
  const release = pipe.activate();
  expect(pipe.send(point)).toBe(true);
  expect(pipe.input()).toEqual({ epoch: 17, points: [point] });
  expect(pipe.input()?.points).toBeUndefined();
  pipe.update({ ...ready, events: ["1", "2", "3"].map(senderId => ({ ...point, senderId })) });
  expect(events.map(e => e.senderId)).toEqual(["1", "2"]);
  release();
  expect(pipe.send(point)).toBe(false);
});

test.each(["blocked", "failed", "connecting"] as const)("publisher state %s revokes unsent input and old tool selection", status => {
  const { pipe } = mount();
  pipe.activate();
  pipe.send(point);
  pipe.update({ status });
  expect(pipe.input()?.points).toBeUndefined();
  pipe.retry();
  expect(!!pipe.input()?.retry).toBe(status === "failed");
  pipe.update({ ...ready, epoch: 18 });
  expect(pipe.send(point)).toBe(false);
});

test("popout turnover and session teardown release the native lease", () => {
  const { pipe, leave, abort } = mount();
  const old = pipe.activate();
  const close = pipe.observe(() => {});
  pipe.activate();
  leave();
  old();
  expect(pipe.send(point)).toBe(true);
  close();
  expect(pipe.input()).toBeUndefined();
  pipe.observe(() => {});
  pipe.update(ready);
  expect(pipe.input()?.points).toBeUndefined();
  pipe.activate();
  session.account = "2";
  expect(pipe.send(point)).toBe(false);
  abort.abort();
  expect(pipe.input()).toBeUndefined();
});
