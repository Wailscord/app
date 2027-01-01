import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ContextMenu } from "@/components/common/menu/ContextMenu";
import { navigable } from "@/components/common/menu/entries";
import { menuNavReducer } from "@/components/common/menu/navigation";
import { afterEach, expect, test, vi } from "vitest";
import type { ExtensionEvent, ExtensionInfo } from "@/platform/types";
import { dispatch, onDispatch } from "@/stores";
import { emit } from "@/platform/mock/emitter";
import { initExtensions, menuItems, refreshExtensions, setMinimumToastDuration, showToast, slotEntries, useContributions } from "./registry";
import type { Activate, ExtensionContext } from "./api";
import { extensionEnv } from "./env";

const { list, host, finishTool } = vi.hoisted(() => ({
  list: vi.fn<() => Promise<ExtensionInfo[]>>(), host: vi.fn<(...args: unknown[]) => Promise<unknown>>(), finishTool: vi.fn<(...args: unknown[]) => Promise<void>>(),
}));
vi.mock("@/platform/native", async () => {
  const events = await import("@/platform/mock/emitter");
  return {
    ExtensionService: { list, host, finishTool },
    errorText: (err: unknown) => err instanceof Error ? err.message : String(err),
    NativeEvents: { onExtensionEvent: (fn: (ev: ExtensionEvent) => void) => events.on("ext:event", (ev) => fn(ev as ExtensionEvent)) },
    proxied: (s: string) => s,
    onClientRequest: () => () => {},
  };
});

function info(id: string, requires?: string, optional = false): ExtensionInfo {
  return {
    manifest: { api: 1, id, name: id, version: "1.0.0" }, frontendUrl: `/${id}`,
    enabled: true, status: "running", settings: {}, dependents: [], size: 1,
    dependencies: requires ? [{ id: requires, optional, installed: true, enabled: true, running: true, versionMatches: true }] : [],
  };
}

function status(payload: ExtensionInfo) {
  emit("ext:event", { ext: "", event: "status", payload });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const modules = new Map<string, Activate>();
const register = (id: string, activate: Activate) => { modules.set(`/${id}`, activate); };
const start = () => initExtensions({ ...extensionEnv, load: async (url) => url.startsWith("data:") ? import(/* @vite-ignore */ url) : { default: modules.get(url) } });

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  stop = undefined;
  list.mockReset();
  vi.restoreAllMocks();
});

test("toasts appear one after another, each for at least the notification minimum", () => {
  const messages = () => useContributions.getState().toasts.map((toast) => toast.message);
  vi.useFakeTimers();
  const restore = setMinimumToastDuration(5000);
  try {
    showToast("default");
    showToast("short", { durationMs: 1000 });
    showToast("long", { durationMs: 7000 });
    vi.advanceTimersByTime(4999);
    expect(messages()).toEqual(["default", "short", "long"]);
    vi.advanceTimersByTime(1);
    expect(messages()).toEqual(["short", "long"]);
    vi.advanceTimersByTime(5000);
    expect(messages()).toEqual(["long"]);
    vi.advanceTimersByTime(6999);
    expect(messages()).toEqual(["long"]);
    vi.advanceTimersByTime(1);
    expect(messages()).toEqual([]);
    showToast("later");
    vi.advanceTimersByTime(5000);
    expect(messages()).toEqual([]);
  } finally {
    restore();
    vi.useRealTimers();
  }
});

test("a module from another address adds a toolbar entry that disappears on disable", async () => {
  const source = `
    export default ({ ui }) => {
      ui.addSlot("channel.header.toolbar", ({ channel }) => channel.name);
    };
  `;
  const entry = { ...info("external-toolbar"), frontendUrl: `data:text/javascript,${encodeURIComponent(source)}` };
  list.mockResolvedValue([entry]);
  stop = start();
  const render = () => {
    const buttons = slotEntries(useContributions.getState().slots, "channel.header.toolbar");
    return renderToStaticMarkup(buttons.map(({ component, key }) => createElement(component, { key, channel: { id: "c", type: 0, name: "Lounge" } })));
  };
  await vi.waitFor(() => expect(render()).toBe("Lounge"));
  status({ ...entry, status: "disabled", enabled: false });
  expect(render()).toBe("");
});

test("required consumers wait for activation, optional ones track providers across disable and re-enable", async () => {
  const provider = info("provider");
  const ready = deferred<void>();
  const required = vi.fn();
  const disposed = vi.fn();
  const updates: unknown[] = [];
  register("provider", async (ctx) => {
    await ready.promise;
    ctx.services.provide("example", 42);
  });
  register("consumer", (ctx) => {
    required(ctx.services.get("example"));
    return disposed;
  });
  register("optional", (ctx) => {
    ctx.services.watch("example", (value) => updates.push(value));
  });
  list.mockResolvedValue([provider, info("consumer", "provider"), info("optional", "provider", true)]);
  stop = start();
  await vi.waitFor(() => expect(updates).toEqual([undefined]));
  expect(required).not.toHaveBeenCalled();
  ready.resolve();
  await vi.waitFor(() => expect(required).toHaveBeenCalledWith(42));
  status({ ...provider, status: "disabled", enabled: false });
  expect(disposed).toHaveBeenCalledOnce();
  expect(updates).toEqual([undefined, 42, undefined]);
  expect(useContributions.getState().extensions[2].dependencies[0]).toMatchObject({
    enabled: false, running: false, reason: "disabled",
  });
  status(provider);
  await vi.waitFor(() => expect(required).toHaveBeenCalledTimes(2));
  expect(updates).toEqual([undefined, 42, undefined, 42]);
  expect(useContributions.getState().extensions[2].dependencies[0]).toMatchObject({
    enabled: true, running: true, reason: undefined,
  });
});

test("optional consumers never see a provisionally registered service, even on a failed start", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const provider = info("preparing");
  const ready = deferred<void>();
  const consumer = deferred<ExtensionContext>();
  const seen: unknown[] = [];
  register("preparing", async (ctx) => {
    ctx.services.provide("draft", "temporary");
    await ready.promise;
    throw new Error("failed after registration");
  });
  register("observer", (ctx) => {
    ctx.services.watch("draft", (v) => seen.push(v));
    consumer.resolve(ctx);
  });
  list.mockResolvedValue([provider, info("observer", "preparing", true)]);
  stop = start();
  const reader = await consumer.promise;
  expect(reader.services.get("draft")).toBeUndefined();
  ready.resolve();
  await vi.waitFor(() => expect(useContributions.getState().frontendFailures.has("preparing")).toBe(true));
  expect(seen).toEqual([undefined]);
});

test("incompatible optional services stay hidden, and nested replacements reach every compatible watcher in order", async () => {
  const source = deferred<ExtensionContext>();
  const reader = deferred<ExtensionContext>();
  const blocked = info("old-reader", "source", true);
  blocked.dependencies[0].versionMatches = false;
  const seen: unknown[] = [];
  const hidden: unknown[] = [];
  register("source", (ctx) => {
    ctx.services.watch("feed", (v) => { if (v === 1) ctx.services.provide("feed", 2); });
    source.resolve(ctx);
  });
  register("reader", (ctx) => { ctx.services.watch("feed", (v) => seen.push(v)); });
  register("old-reader", (ctx) => {
    ctx.services.watch("feed", (v) => hidden.push(v));
    reader.resolve(ctx);
  });
  list.mockResolvedValue([info("source"), info("reader", "source"), blocked]);
  stop = start();
  const provider = await source.promise;
  const incompatible = await reader.promise;
  await vi.waitFor(() => expect(seen).toEqual([undefined]));
  const retireFirst = provider.services.provide("feed", 1);
  retireFirst();
  expect(provider.services.get("feed")).toBe(2);
  expect(incompatible.services.get("feed")).toBeUndefined();
  status({ ...info("source"), enabled: false, status: "disabled" });
  expect(seen).toEqual([undefined, 1, 2]);
  expect(hidden).toEqual([undefined]);
});

test("named and wildcard extensions see only scoped summary invalidations, not private history", async () => {
  const t = "CONVERSATION_SUMMARY_UPDATE";
  const named = vi.fn(), wildcard = vi.fn(), internal = vi.fn();
  const ready = deferred<void>();
  register("summary-observer", (ctx) => {
    ctx.discord.on(t, named);
    ctx.discord.on("*", wildcard);
    ready.resolve();
  });
  list.mockResolvedValue([info("summary-observer")]);
  stop = start();
  await ready.promise;
  const off = onDispatch(internal);
  try {
    const scope = { channel_id: "9007199254740993", guild_id: "123" };
    const raw = { t, s: 7, extra: "private", d: { ...scope, summaries: [{ topic: "private", summ_short: "private", people: ["4"] }], extra: "private" } };
    dispatch(raw);
    expect(internal).toHaveBeenCalledWith(raw);
    for (const d of [{ ...scope, channel_id: "0" }, { ...scope, guild_id: "private" }, { channel_id: "1" }, null]) {
      dispatch({ t, s: 8, d });
    }
    const normal = { t: "RESUMED", s: 9, d: { replayed_events: 2 } };
    dispatch(normal);
    const invalidation = { t, s: 7, d: scope };
    expect(named.mock.calls).toEqual([[invalidation]]);
    expect(wildcard.mock.calls).toEqual([[invalidation], [normal]]);
    expect(raw.d.summaries[0].topic).toBe("private");
  } finally {
    off();
  }
});

test("a broken listener leaves sibling listeners active and unchanged settings do not fire twice", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const provider = info("options");
  const seen: unknown[] = [];
  const ready = deferred<void>();
  register("options", (ctx) => {
    ctx.settings.onChange(() => { throw new Error("invalid field"); });
    ctx.settings.onChange((settings) => seen.push(settings));
    ctx.backend.on("update", () => { throw new Error("invalid data"); });
    ctx.backend.on("update", (value) => seen.push(value));
    ready.resolve();
  });
  list.mockResolvedValue([provider]);
  stop = start();
  await ready.promise;
  const edited = { ...provider, settings: { mode: "manual" } };
  status(edited);
  status(edited);
  emit("ext:event", { ext: "options", event: "update", payload: "refreshed" });
  expect(seen).toEqual([{ mode: "manual" }, "refreshed"]);
});

test("frontend failures block only required consumers until the provider is restarted", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const provider = info("unstable");
  const required = vi.fn();
  const downstream = vi.fn();
  const optional = vi.fn();
  let attempts = 0;
  register(provider.manifest.id, async (ctx) => {
    attempts++;
    ctx.ui.addSlot("app.overlays", () => null);
    ctx.services.provide("unstable-service", attempts);
    if (attempts === 1) throw new Error("Missing configuration");
  });
  register("required", (ctx) => { required(ctx.services.get("unstable-service")); });
  register("downstream", downstream);
  register("independent", (ctx) => { ctx.services.watch("unstable-service", optional); });
  const native = [provider, info("required", "unstable"), info("downstream", "required"), info("independent", "unstable", true)];
  list.mockResolvedValue(native);
  stop = start();
  const failures = () => useContributions.getState().frontendFailures;
  await vi.waitFor(() => expect(failures().get("downstream")?.status).toBe("blocked"));
  expect(failures().get("unstable")).toEqual({ status: "failed", message: "Missing configuration" });
  expect(failures().get("required")).toMatchObject({ status: "blocked", message: expect.stringContaining("unstable") });
  expect(useContributions.getState().extensions.map((e) => e.status)).toEqual(["running", "running", "running", "running"]);
  expect(useContributions.getState().slots).toEqual([]);
  expect(optional).toHaveBeenLastCalledWith(undefined);
  expect(required).not.toHaveBeenCalled();
  expect(downstream).not.toHaveBeenCalled();

  status(info("independent", "unstable", true));
  status({ ...provider, settings: { edited: true } });
  await refreshExtensions();
  expect(attempts).toBe(1);
  expect(failures().size).toBe(3);
  status({ ...provider, enabled: false, status: "disabled" });
  expect(failures().size).toBe(0);
  status(provider);
  await vi.waitFor(() => expect(downstream).toHaveBeenCalledOnce());
  expect(required).toHaveBeenCalledWith(2);
  expect(optional).toHaveBeenLastCalledWith(2);
  expect(useContributions.getState().slots.map((e) => e.ext)).toEqual(["unstable"]);
  expect(failures().size).toBe(0);
});

test("menu predicate and label exceptions leave sibling entries usable, including in submenus", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const broken = () => { throw new Error("missing emoji"); };
  const select = vi.fn();
  register("emoji-menu", (ctx) => {
    ctx.ui.addContextMenuItem("emoji", { id: "predicate", visible: broken, label: "Broken" });
    ctx.ui.addContextMenuItem("emoji", { id: "label", label: broken });
    ctx.ui.addContextMenuItem("emoji", { id: "empty", label: "Empty", children: [
      { id: "hidden", visible: () => false, label: "Hidden" },
    ] });
    ctx.ui.addContextMenuItem("emoji", { id: "group", label: "Tools", children: [
      { id: "hidden", visible: () => false, label: "Hidden" },
      { id: "bad", label: broken },
      { id: "copy", label: ({ emoji }) => `Copy ${emoji.name}`, onSelect: select },
    ] });
  });
  list.mockResolvedValue([info("emoji-menu")]);
  stop = start();
  await vi.waitFor(() => expect(useContributions.getState().menus).toHaveLength(4));
  const ctx = { emoji: { id: null, name: "wave" } };
  const items = menuItems(useContributions.getState().menus, "emoji", ctx);
  expect(items.map((item) => item.label)).toEqual(["Tools"]);
  const child = items[0].children?.[0];
  expect(items[0].children).toMatchObject([{ type: "item", label: "Copy wave" }]);
  if (child?.type === "item") child.action?.();
  expect(select).toHaveBeenCalledWith(ctx);
});

test("arrow selection follows the same extension when another inspect action disappears", async () => {
  const selected: string[] = [];
  for (const id of ["first", "second"]) {
    register(id, (ctx) => {
      ctx.ui.addContextMenuItem("emoji", {
        id: "inspect", label: id, visible: ({ emoji }) => id === "second" || emoji.id != null,
        icon: ({ size }) => createElement("svg", { width: size, height: size }),
        onSelect: ({ emoji }) => selected.push(`${id}:${emoji.name}`),
      });
    });
  }
  list.mockResolvedValue([info("first"), info("second")]);
  stop = start();
  await vi.waitFor(() => expect(useContributions.getState().menus).toHaveLength(2));
  const menus = useContributions.getState().menus;
  const items = menuItems(menus, "emoji", { emoji: { id: "123", name: "wave" } });
  const html = renderToStaticMarkup(createElement(ContextMenu, { items, inline: true, onClose: vi.fn() }));
  expect(html.match(/<svg width="20" height="20"/g)).toHaveLength(2);
  const initial = { items: navigable(items), focusPath: [], hovering: false };
  const first = menuNavReducer(initial, { type: "NAVIGATE_DOWN" });
  const second = menuNavReducer(first, { type: "NAVIGATE_DOWN" });
  items.find((item) => item.id === second.focusPath[0])?.action?.();
  expect(selected).toEqual(["second:wave"]);
  const remaining = menuItems(menus, "emoji", { emoji: { id: null, name: "smile" } });
  const update = { type: "UPDATE_ITEMS" as const, items: navigable(remaining) };
  expect(menuNavReducer(first, update).focusPath).toEqual([]);
  const focus = menuNavReducer(second, update).focusPath;
  remaining.find((item) => item.id === focus[0])?.action?.();
  expect(selected).toEqual(["second:wave", "second:smile"]);
});

test("a status event during the initial list wins over an older native response", async () => {
  const old = deferred<ExtensionInfo[]>();
  const item = info("late-status");
  const activate = vi.fn();
  register(item.manifest.id, activate);
  list.mockReturnValueOnce(old.promise);
  stop = start();
  status({ ...item, enabled: false, status: "disabled" });
  old.resolve([item]);
  await vi.waitFor(() => expect(useContributions.getState().extensions[0]?.status).toBe("disabled"));
  expect(activate).not.toHaveBeenCalled();
});

test("logout revokes old contexts and disposes delayed activation without removing a new session's UI", async () => {
  const old = deferred<ExtensionContext>();
  const finish = deferred<void>();
  const dispose = vi.fn();
  const pending = deferred<ExtensionInfo[]>();
  const item = info("switch");
  register("switch", async (ctx) => {
    ctx.ui.addSlot("app.overlays", () => null);
    old.resolve(ctx);
    await finish.promise;
    return dispose;
  });
  list.mockResolvedValue([item]);
  stop = start();
  const stale = await old.promise;
  const readUser = stale.data.getCurrentUser;
  list.mockReturnValueOnce(pending.promise);
  const refresh = refreshExtensions();
  stop();
  expect(useContributions.getState().slots).toEqual([]);
  register("switch", (ctx) => { ctx.ui.addSlot("account.panel.buttons", () => null); });
  stop = start();
  await vi.waitFor(() => expect(useContributions.getState().slots[0]?.slot).toBe("account.panel.buttons"));
  pending.resolve([]);
  await refresh;
  finish.resolve();
  await vi.waitFor(() => expect(dispose).toHaveBeenCalledOnce());
  expect(() => stale.data.getCurrentUser()).toThrow();
  expect(readUser).toThrow(/inactive/);
  expect(() => stale.ui.addSlot("app.overlays", () => null)).toThrow(/inactive/);
  expect(useContributions.getState().slots.map((entry) => entry.slot)).toEqual(["account.panel.buttons"]);
});

test("a replaced extension loads its new module, and its styles leave with it", async () => {
  const links = new Set<string>();
  vi.stubGlobal("document", {
    createElement: () => {
      const link = { href: "", onload: () => {}, remove: () => links.delete(link.href) };
      return link;
    },
    head: { append: (link: { href: string; onload(): void }) => { links.add(link.href); link.onload(); } },
  });
  const [first, second] = [vi.fn(), vi.fn()];
  modules.set("/a/1", first).set("/a/2", second);
  const item = { ...info("a"), frontendUrl: "/a/1", styleUrls: ["/a/1.css"] };
  list.mockResolvedValue([item]);
  stop = start();
  await vi.waitFor(() => expect(first).toHaveBeenCalledOnce());
  expect([...links]).toEqual(["/a/1.css"]);
  list.mockResolvedValue([{ ...item, frontendUrl: "/a/2", styleUrls: ["/a/2.css"] }]);
  emit("ext:event", { ext: "", event: "list", payload: null });
  await vi.waitFor(() => expect(second).toHaveBeenCalledOnce());
  expect([...links]).toEqual(["/a/2.css"]);
  status({ ...item, frontendUrl: "/a/2", status: "disabled", enabled: false });
  expect(links.size).toBe(0);
  vi.unstubAllGlobals();
});

test("requests go through the extension's own permissions and keep Discord's error", async () => {
  const ready = deferred<ExtensionContext>();
  register("caller", ready.resolve);
  list.mockResolvedValue([info("caller")]);
  stop = start();
  const ctx = await ready.promise;
  host.mockResolvedValueOnce({ id: "1" });
  await expect(ctx.discord.request("GET", "/users/1", { query: { with: "a", ids: ["1", "2"] } })).resolves.toEqual({ id: "1" });
  expect(host).toHaveBeenLastCalledWith("caller", "discord.request", { method: "GET", path: "/users/1", query: { with: ["a"], ids: ["1", "2"] }, body: undefined, reason: undefined });
  host.mockRejectedValueOnce(Object.assign(new Error("Missing Access"), { cause: { status: 403, code: 50001 } }));
  await expect(ctx.discord.request("DELETE", "/channels/1")).rejects.toMatchObject({ message: "Missing Access", status: 403, code: 50001 });
  host.mockResolvedValueOnce(null);
  await expect(ctx.storage.get("missing")).resolves.toBeUndefined();
  stop();
  await expect(ctx.storage.set("key", 1)).rejects.toThrow(/inactive/);
});

test("an agent's tool call runs in the frontend that handles it, until that stops", async () => {
  register("tools", ({ tools }) => {
    tools.handle<{ text: string }>("shout", ({ arguments: { text } }) => text.toUpperCase());
    tools.handle("fail", () => { throw new Error("not now"); });
  });
  list.mockResolvedValue([info("tools")]);
  stop = start();
  finishTool.mockResolvedValue();
  const call = async (name: string) => {
    finishTool.mockClear();
    emit("ext:event", { ext: "", event: "tool", payload: { id: name, ext: "tools", call: { name, arguments: { text: "hi" } } } });
    await vi.waitFor(() => expect(finishTool).toHaveBeenCalled());
    return finishTool.mock.calls[0];
  };
  await vi.waitFor(async () => expect(await call("shout")).toEqual(["shout", "HI", ""]));
  expect(await call("fail")).toEqual(["fail", null, "not now"]);
  status({ ...info("tools"), status: "disabled", enabled: false });
  expect(await call("shout")).toEqual(["shout", null, expect.stringContaining("not ready")]);
});

test("fetch passes bytes in both directions", async () => {
  host.mockResolvedValue({ status: 404, headers: { "Content-Type": ["text/plain"] }, body: btoa("gone") });
  let answer: Promise<Response> | undefined;
  register("net", (ctx) => { answer = ctx.fetch("https://a.example", { method: "POST", body: "x", headers: { a: "b" } }); });
  list.mockResolvedValue([info("net")]);
  stop = start();
  await vi.waitFor(() => expect(answer).toBeDefined());
  const response = await answer;
  expect([response?.status, response?.headers.get("content-type"), await response?.text()]).toEqual([404, "text/plain", "gone"]);
  expect(host).toHaveBeenCalledWith("net", "fetch", { method: "POST", url: "https://a.example", headers: { a: ["b"] }, body: btoa("x") });
});

test("uploads and messages need the permission from the manifest", async () => {
  const upload = vi.fn().mockResolvedValue([]);
  const contexts: ExtensionContext[] = [];
  for (const id of ["reader", "writer"]) register(id, (ctx) => { contexts.push(ctx); });
  const writer = info("writer");
  writer.manifest.permissions = ["discord.write"];
  list.mockResolvedValue([info("reader"), writer]);
  stop = initExtensions({ ...extensionEnv, messages: { ...extensionEnv.messages, upload }, load: async (url) => ({ default: modules.get(url) }) });
  await vi.waitFor(() => expect(contexts).toHaveLength(2));
  await expect(contexts[0].discord.upload("1", [])).rejects.toThrow("discord.write");
  expect(upload).not.toHaveBeenCalled();
  await expect(contexts[1].discord.upload("1", [])).resolves.toEqual([]);
});
