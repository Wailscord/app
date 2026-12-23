import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { afterEach, expect, test, vi } from "vitest";

const parent = readFileSync(new URL("../../../../internal/app/main_activity_bootstrap.js", import.meta.url), "utf8");
const shim = readFileSync(new URL("../../../../internal/app/activity_shim.mjs", import.meta.url), "utf8");
const source = parent + "\n" + shim.replace(/^export /, "");
const origin = "https://guest.test";

class TestPort {
  onmessage?: (event: { data: unknown }) => void;
  onmessageerror?: () => void;
  postMessage = vi.fn();
  close = vi.fn();
  deliver(data: unknown) { this.onmessage?.({ data }); }
}

function mount(version = "1") {
  const ports: TestPort[] = [];
  class Channel {
    port1 = new TestPort();
    port2 = new TestPort();
    constructor() { ports.push(this.port1, this.port2); }
  }
  vi.useFakeTimers();
  const postMessage = vi.fn(), send = vi.fn();
  const window = Object.assign(new EventTarget(), {
    origin: "null", webkit: { messageHandlers: { activity: { postMessage: send } } },
    setActivityTooltip: undefined as ((json: string | null) => void) | undefined,
    setActivityMuted: undefined as ((muted: boolean) => boolean) | undefined,
    postToActivity: undefined as ((json: string) => boolean) | undefined,
  });
  class Element extends EventTarget {
    children: Element[] = [];
    textContent = "";
    style: Record<string, string> = {};
    setAttribute = vi.fn();
    append(...elements: Element[]) { this.children.push(...elements); }
    remove() { body.children = body.children.filter(child => child !== this); }
    getBoundingClientRect() { return { width: 120, height: 40 }; }
  }
  const body = new Element();
  const frame = Object.assign(new Element(), { contentWindow: { postMessage }, isConnected: true });
  const document = Object.assign(new EventTarget(), {
    body, hidden: false, createElement: (tag: string) => tag === "iframe" ? frame : new Element(),
  });
  const context = createContext({ URL, setTimeout, clearTimeout, window, top: window, document, innerWidth: 400, innerHeight: 240,
    location: { href: "about:blank" }, guestURL: origin + "/?theme=dark&font_scale=110&discord_shim=" + version, guestOrigin: origin,
    MessageChannel: Channel, muted: true, limit: 2048 });
  runInContext("(() => {\n" + source + "\n})()", context);
  function show(fields: Record<string, unknown> = {}) {
    window.setActivityTooltip?.(JSON.stringify({ text: "Next", x: 200, y: 120, ...fields }));
    return body.children[1];
  }
  function hello(nonce: unknown, from = origin, source = frame.contentWindow, ports: TestPort[] = []) {
    window.dispatchEvent(Object.assign(new Event("message"), { origin: from, source, ports, data: { discordEmbeddedAppShim: "hello", nonce } }));
  }
  return { window, document, frame, body, send, postMessage, show, ports, hello };
}

afterEach(() => vi.useRealTimers());

test("shim offers require an assigned, exact-origin frame and a bounded string nonce", () => {
  const legacy = mount();
  legacy.hello("ignored");
  expect(legacy.postMessage).not.toHaveBeenCalled();
  const { hello, frame, ports, postMessage, send } = mount("2");
  hello("bad", "null");
  hello("bad", origin + ".example");
  hello("bad", origin, { postMessage: vi.fn() });
  hello("bad", origin, frame.contentWindow, [new TestPort()]);
  for (const value of [null, 1, [], "", "x".repeat(257)]) hello(value);
  expect(ports).toEqual([]);
  hello("first");
  expect(postMessage).toHaveBeenCalledExactlyOnceWith({ discordEmbeddedAppShim: "connection_open", nonce: "first" }, origin, [ports[1]]);
  const host = ports[0];
  host.deliver({ type: 0, state: { audible: true } });
  expect(host.postMessage).not.toHaveBeenCalled();
  host.deliver({ type: 2 });
  host.deliver({ type: 2 });
  expect(host.postMessage.mock.calls).toEqual([[{ type: 0, state: { muted: true } }], [{ type: 1, keybinds: [] }]]);
  host.deliver([1, { cmd: "AUTHENTICATE", nonce: "from-port" }]);
  host.deliver({ type: 3, keybind: { type: "keydown", keyCode: 65 } });
  host.deliver({ type: 0, state: { audible: 1 } });
  expect(send).not.toHaveBeenCalled();
  host.deliver({ type: 0, state: { audible: true, muted: false, token: "private" } });
  host.deliver({ type: 0, state: { audible: true } });
  expect(send).toHaveBeenCalledExactlyOnceWith("audible");
  host.deliver({ type: 1 });
  expect(host.close).toHaveBeenCalledOnce();
  expect(send).toHaveBeenLastCalledWith("silent");
});

test("only an accepted replacement takes over mute updates, and teardown retires both ports", () => {
  const { hello, ports, window, send } = mount("2");
  hello("first");
  const first = ports[0];
  first.deliver({ type: 2 });
  first.deliver({ type: 0, state: { audible: true } });
  hello("second");
  const late = ports[2].onmessage;
  hello("third");
  expect(ports[2].close).toHaveBeenCalledOnce();
  late?.({ data: { type: 2 } });
  window.setActivityMuted?.(false);
  window.setActivityMuted?.(false);
  expect(first.postMessage.mock.calls.slice(2)).toEqual([[{ type: 0, state: { muted: false } }]]);
  const next = ports[4];
  const stale = first.onmessage;
  next.deliver({ type: 2 });
  expect(first.close).toHaveBeenCalledOnce();
  expect(next.postMessage).toHaveBeenNthCalledWith(1, { type: 0, state: { muted: false } });
  stale?.({ data: { type: 0, state: { audible: true } } });
  expect(send.mock.calls).toEqual([["audible"], ["silent"]]);
  next.deliver({ type: 0, state: { audible: true } });
  hello("pending");
  window.dispatchEvent(new Event("pagehide"));
  expect(send).toHaveBeenLastCalledWith("silent");
  expect(next.close).toHaveBeenCalledOnce();
  expect(ports[6].close).toHaveBeenCalledOnce();
});

test("a failed transfer does not displace live audio, and a broken stream clears its indicator", () => {
  const { hello, ports, postMessage, send } = mount("2");
  hello("live");
  ports[0].deliver({ type: 2 });
  ports[0].deliver({ type: 0, state: { audible: true } });
  postMessage.mockImplementationOnce(() => { throw new DOMException("Detached", "DataCloneError"); });
  hello("failed");
  expect(ports[2].close).toHaveBeenCalledOnce();
  expect(ports[3].close).toHaveBeenCalledOnce();
  expect(ports[0].close).not.toHaveBeenCalled();
  ports[0].onmessageerror?.();
  expect(send.mock.calls).toEqual([["audible"], ["silent"]]);
});

test("the guest can request a hint, but only a verified native response can draw it", () => {
  const { window, frame, send, postMessage, body, show } = mount();
  const data = [1, { cmd: "SHOW_TOOLTIP", nonce: "one", args: { text: "Next", x: 10, y: 20 } }];
  const message = (from: string, sender: unknown, packet: unknown) => window.dispatchEvent(Object.assign(new Event("message"), { origin: from, source: sender, data: packet }));
  message(origin, {}, data);
  message(origin + ".example", frame.contentWindow, data);
  message(origin, frame.contentWindow, data[1]);
  message(origin, frame.contentWindow, ["x".repeat(2048)]);
  expect(send).not.toHaveBeenCalled();
  message(origin, frame.contentWindow, data);
  expect(send).toHaveBeenCalledExactlyOnceWith(JSON.stringify(data));
  expect(body.children).toEqual([frame]);
  const label = "<img src=x onerror=alert()>";
  const box = show({ text: label, shortcut: "mod+shift+Z" });
  expect(box.children[1].children.map(child => child.textContent)).toEqual([label, "⌘", "⇧", "Z"]);
  expect(postMessage).not.toHaveBeenCalled();
  const reply = [1, { cmd: "SHOW_TOOLTIP", nonce: "one", data: { shown: true } }];
  window.postToActivity?.(JSON.stringify(reply));
  expect(postMessage).toHaveBeenCalledExactlyOnceWith(reply, origin);
});

test("only an exact-origin content share separates file bytes from the bounded manifest", () => {
  const { window, frame, send } = mount();
  const file = { filename: "round.gif", data: "A".repeat(8000), content_type: "image/gif" };
  const packet = (cmd: string, attachments: unknown[]) => [1, { cmd, nonce: "one", args: { content: "Next round", attachments } }];
  function post(data: unknown, from = origin, source = frame.contentWindow) {
    window.dispatchEvent(Object.assign(new Event("message"), { origin: from, source, data: structuredClone(data) }));
  }
  const request = packet("SHARE_CONTENT", [file, file]);
  post(request, origin + ".example");
  post(request, origin, { postMessage: vi.fn() });
  post({ manifest: "[]", files: [file.data] });
  post(packet("SHARE_LINK", [file]));
  post(packet("SHARE_CONTENT", [{ ...file, filename: "x".repeat(2048) }]));
  expect(send).not.toHaveBeenCalled();
  post(request);
  const meta = { filename: file.filename, content_type: file.content_type };
  expect(send).toHaveBeenCalledExactlyOnceWith({ manifest: JSON.stringify(packet("SHARE_CONTENT", [meta, meta])), files: [file.data, file.data] });
  for (const invalid of [[file, { ...file, data: "" }], [{ ...file, data: "a\0b" }], Array(11).fill(file), [{ data: "A".repeat(14_000_001) }]]) {
    send.mockClear();
    post(packet("SHARE_CONTENT", invalid));
    expect(send).toHaveBeenCalledExactlyOnceWith(JSON.stringify([1, { cmd: "SHARE_CONTENT", nonce: "one", args: {} }]));
  }
});
test("replacing a label restarts its eight seconds, and a hidden or resized frame retains none", () => {
  const { window, document, body, show } = mount();
  show();
  vi.advanceTimersByTime(7000);
  const newer = show({ text: "New" });
  vi.advanceTimersByTime(7999);
  expect(body.children).toHaveLength(2);
  expect(body.children[1]).toBe(newer);
  vi.advanceTimersByTime(1);
  expect(body.children).toHaveLength(1);
  for (const packet of [null, "null"]) {
    show();
    window.setActivityTooltip?.(packet);
    expect(body.children).toHaveLength(1);
  }
  show();
  window.dispatchEvent(new Event("resize"));
  expect(body.children).toHaveLength(1);
  show();
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  expect(body.children).toHaveLength(1);
  expect(show()).toBeUndefined();
});

test.each([
  [{}, 140, 72], [{ position: "bottom", align: "left" }, 200, 128],
  [{ position: "left", align: "bottom" }, 72, 80], [{ position: "right", align: "top" }, 208, 120],
  [{ x: 0, y: 0 }, 4, 8], [{ x: 65535, y: 65535, position: "right" }, 272, 196],
] as const)("tooltip stays inside the assigned viewport for %j", (options, left, top) => {
  const box = mount().show(options);
  expect(box.style.left).toBe(left + "px");
  expect(box.style.top).toBe(top + "px");
});
