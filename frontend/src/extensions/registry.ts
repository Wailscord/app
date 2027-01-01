import { createElement, type ComponentType, type ReactNode } from "react";
import { create } from "zustand";
import { shallow } from "zustand/shallow";
import type { ItemEntry } from "@/components/common/menu/entries";
import type { IconProps } from "@/icons";
import { ExtensionService, NativeEvents, errorText } from "@/platform/native";
import { isAndroid } from "@/platform/phone";
import { watchClientOptions } from "./clientOptions";
import { currentDependencies } from "./dependencies";
import { ExtensionBoundary } from "./Boundary";
import { addHook, refreshHooks } from "./hooks";
import type { ExtensionInfo, GatewayDispatch } from "@/platform/types";
import type {
  ContextMenuItem,
  ContextMenuTarget,
  ContextMenuTargets,
  Activate,
  DiscordData,
  DiscordError,
  ExtensionContext,
  FetchOptions,
  FriendsTab,
  Notice,
  PickerTab,
  Platform,
  SettingsSection,
  SlotName,
  SlotProps,
  RequestOptions,
  ToolCall,
  ToastOptions,
  Unsubscribe,
} from "./api";
import { base64, unbase64 } from "@/utils/mediaBytes";
import { snowflake } from "@/utils/snowflake";

interface StoredSlot {
  key: string;
  ext: string;
  order: number;
  slot: SlotName;
  component: unknown;
}

interface StoredMenu {
  target: ContextMenuTarget;
  resolve(ctx: ContextMenuTargets[ContextMenuTarget]): ItemEntry | undefined;
}

export interface SlotEntry<S extends SlotName> {
  key: string;
  ext: string;
  order: number;
  component: ComponentType<SlotProps[S]>;
}

export interface ModalEntry {
  key: string;
  ext: string;
  render: (close: () => void) => ReactNode;
  close: () => void;
}

export interface ToastEntry {
  key: string;
  message: string;
  kind: NonNullable<ToastOptions["kind"]>;
  icon?: ComponentType<IconProps>;
  durationMs: number;
}

interface FrontendFailure {
  status: "failed" | "blocked";
  message: string;
}

interface ContributionState {
  extensions: ExtensionInfo[];
  frontendFailures: ReadonlyMap<string, FrontendFailure>;
  slots: StoredSlot[];
  menus: StoredMenu[];
  settings: (Required<SettingsSection> & { ext: string })[];
  friendsTabs: (FriendsTab & { key: string; ext: string })[];
  pickerTabs: (PickerTab & { view: `extension-${string}`; ext: string })[];
  modals: ModalEntry[];
  toasts: ToastEntry[];
}

export const useContributions = create<ContributionState>(() => ({
  extensions: [],
  frontendFailures: new Map(),
  slots: [],
  menus: [],
  settings: [],
  friendsTabs: [],
  pickerTabs: [],
  modals: [],
  toasts: [],
}));

let seq = 0;
const nextKey = () => `c${++seq}`;

export interface RegistryEnv extends Pick<ExtensionContext, "voice" | "guilds" | "favorites" | "device" | "composer" | "files" | "openChannel" | "openProfile" | "navigate"> {
  presence: Omit<ExtensionContext["presence"], "setActivity">;
  data: DiscordData;
  openMedia: ExtensionContext["ui"]["openMedia"];
  notify(ext: string, notice: Notice): Promise<void>;
  onDispatch(fn: (d: GatewayDispatch) => void, early?: boolean): Unsubscribe;
  onRequest: ExtensionContext["discord"]["onRequest"];
  messages: Pick<ExtensionContext["discord"], "upload" | "sendMessage" | "getReactionUsers">;
  load(url: string): Promise<{ default?: unknown }>;
}

interface Activation {
  cleanups: Set<Unsubscribe>;
  ready: Promise<boolean>;
  started: boolean;
}

interface Service {
  owner: string;
  impl: unknown;
  published: boolean;
  remove: Unsubscribe;
}

type Watcher = (owner: string, impl: unknown) => void;

const active = new Map<string, Activation>();
let pendingList: Map<string, ExtensionInfo> | null = null;
const services = new Map<string, Service>();
const serviceWatchers = new Map<string, Set<Watcher>>();
const serviceUpdates: { name: string; owner: string; impl: unknown; listeners: Watcher[] }[] = [];
let env: RegistryEnv | null = null;

function settingsOf(id: string, list: ExtensionInfo[]): Record<string, unknown> | undefined {
  return list.find((e) => e.manifest.id === id)?.settings;
}

function deliver<T>(id: string, fn: (value: T) => unknown, value: T): void {
  const report = (error: unknown) => console.error(`[extensions] ${id} callback failed`, error);
  try {
    const result = fn(value);
    if (result instanceof Promise) result.catch(report);
  } catch (error) {
    report(error);
  }
}

function bindMenuItem<C>(ext: string, item: ContextMenuItem<C>, current: () => void): (ctx: C) => ItemEntry | undefined {
  const id = `ext-${nextKey()}`;
  const { icon: Icon, onSelect } = item;
  const icon: ItemEntry["icon"] = Icon && (({ width }) => createElement(ExtensionBoundary, {
    ext,
    children: createElement(Icon, { size: typeof width === "number" ? width : undefined }),
  }));
  const select = onSelect && ((ctx: C) => {
    current();
    return onSelect(ctx);
  });
  const children = item.children?.map((child) => bindMenuItem(ext, child, current));
  return (ctx) => {
    try {
      if (item.visible?.(ctx) === false) return;
      const label = typeof item.label === "function" ? item.label(ctx) : item.label;
      if (typeof label !== "string") throw new TypeError("Expected a text menu label");
      const entries = children?.flatMap((resolve) => resolve(ctx) ?? []);
      if (entries?.length === 0 && !select) return;
      return {
        type: "item", id, label, icon,
        color: item.danger ? "danger" : "default",
        action: select && (() => deliver(ext, select, ctx)),
        children: entries,
      };
    } catch (error) {
      console.error(`[extensions] ${ext} could not display menu item ${item.id}`, error);
      return undefined;
    }
  };
}

type Track = (un: Unsubscribe) => Unsubscribe;

function makeUI(id: string, track: Track, current: () => void, write: () => void, { openMedia, notify }: RegistryEnv): ExtensionContext["ui"] {
  return {
    addContextMenuItem: <T extends ContextMenuTarget>(target: T, item: ContextMenuItem<ContextMenuTargets[T]>) => {
      if (target === "greeting") write();
      else current();
      const entry = { target, resolve: bindMenuItem(id, item, current) };
      useContributions.setState((s) => ({ menus: [...s.menus, entry] }));
      return track(() => useContributions.setState((s) => ({ menus: s.menus.filter((m) => m !== entry) })));
    },
    addSlot: <S extends SlotName>(slot: S, component: ComponentType<SlotProps[S]>, options?: { order?: number }) => {
      current();
      const key = nextKey();
      const entry: StoredSlot = { key, ext: id, order: options?.order ?? 0, slot, component };
      useContributions.setState((s) => ({ slots: [...s.slots, entry] }));
      return track(() => useContributions.setState((s) => ({ slots: s.slots.filter((e) => e.key !== key) })));
    },
    addSettingsSection: (section) => {
      current();
      const entry = { group: "extensions" as const, ...section, ext: id };
      useContributions.setState((s) => ({ settings: [...s.settings, entry] }));
      return track(() => useContributions.setState((s) => ({ settings: s.settings.filter((e) => e !== entry) })));
    },
    addFriendsTab: (tab) => {
      current();
      const entry = { ...tab, ext: id, key: nextKey() };
      useContributions.setState((s) => ({ friendsTabs: [...s.friendsTabs, entry] }));
      return track(() => useContributions.setState((s) => ({ friendsTabs: s.friendsTabs.filter((e) => e !== entry) })));
    },
    addPickerTab: (tab) => {
      write();
      const entry = { ...tab, ext: id, view: `extension-${id}-${tab.id}` as const };
      useContributions.setState((s) => ({ pickerTabs: [...s.pickerTabs, entry] }));
      return track(() => useContributions.setState((s) => ({ pickerTabs: s.pickerTabs.filter((e) => e !== entry) })));
    },
    notify: async (notice) => {
      current();
      await notify(id, notice);
    },
    openModal: (render) => {
      current();
      const key = nextKey();
      const close = track(() => useContributions.setState((s) => ({ modals: s.modals.filter((m) => m.key !== key) })));
      useContributions.setState((s) => ({ modals: [...s.modals, { key, ext: id, render, close }] }));
      return close;
    },
    toast: (message, options) => {
      if (active.has(id)) {
        current();
        showToast(message, options);
      }
    },
    openMedia: (items, index) => {
      current();
      return track(openMedia(items, index));
    },
  };
}

function notifyService(name: string, owner: string, impl: unknown): void {
  const watchers = serviceWatchers.get(name);
  if (!watchers) return;
  serviceUpdates.push({ name, owner, impl, listeners: [...watchers] });
  if (serviceUpdates.length > 1) return;
  for (const update of serviceUpdates) {
    const current = serviceWatchers.get(update.name);
    for (const fn of update.listeners) {
      if (current?.has(fn)) fn(update.owner, update.impl);
    }
  }
  serviceUpdates.length = 0;
}

function makeServices(
  info: ExtensionInfo,
  track: Track,
  current: () => Activation,
): ExtensionContext["services"] {
  const { id } = info.manifest;
  const accepts = (owner: string) => {
    const { dependencies } = useContributions.getState().extensions.find((e) => e.manifest.id === id) ?? info;
    return !dependencies.some((d) => d.id === owner && !d.versionMatches);
  };
  const lookup = (name: string) => {
    const entry = services.get(name);
    return entry?.published && accepts(entry.owner) ? entry.impl : undefined;
  };
  return {
    provide: (name, impl) => {
      const activation = current();
      const taken = services.get(name);
      if (taken != null && taken.owner !== id) {
        throw new Error(`service ${name} is provided by ${taken.owner}`);
      }
      const entry: Service = {
        owner: id, impl, published: activation.started,
        remove: track(() => {
          if (services.get(name) !== entry) return;
          services.delete(name);
          if (entry.published) notifyService(name, id, undefined);
        }),
      };
      services.set(name, entry);
      taken?.remove();
      if (entry.published) notifyService(name, id, impl);
      return entry.remove;
    },
    get: <T>(name: string) => {
      current();
      return lookup(name) as T | undefined;
    },
    watch: <T>(name: string, fn: (impl: T | undefined) => void) => {
      current();
      const set = serviceWatchers.get(name) ?? new Set<Watcher>();
      serviceWatchers.set(name, set);
      const cb: Watcher = (owner, impl) => {
        if (accepts(owner)) deliver(id, fn, impl as T | undefined);
      };
      set.add(cb);
      const unwatch = track(() => {
        set.delete(cb);
        if (!set.size) serviceWatchers.delete(name);
      });
      deliver(id, fn, lookup(name) as T | undefined);
      return unwatch;
    },
  };
}

const platform: Platform = isAndroid ? "android" : navigator.userAgent.includes("Mac") ? "macos" : navigator.userAgent.includes("Windows") ? "windows" : "linux";

function guarded<T extends object>(methods: T, current: () => void): T {
  const guard = (method: unknown) => typeof method !== "function" ? method : (...args: unknown[]) => {
    current();
    return Reflect.apply(method, methods, args);
  };
  return Object.fromEntries(Object.entries(methods).map(([key, method]) => [key, guard(method)])) as T;
}

interface HostError {
  message?: string;
  cause?: { status?: number; code?: number };
}

function discordError(error: unknown): unknown {
  const { cause, message } = error as HostError;
  if (cause?.status == null) return error;
  return Object.assign(new Error(message), { name: "DiscordError", status: cause.status, code: cause.code ?? 0 }) satisfies DiscordError;
}

function makeHost(id: string, current: () => void) {
  const host = async <T>(method: string, params: unknown) => {
    current();
    const result = await ExtensionService.host<T>(id, method, params);
    current();
    return result;
  };
  const storage: ExtensionContext["storage"] = {
    get: async <T>(key: string) => await host<T | null>("storage.get", { key }) ?? undefined,
    set: (key, value) => host("storage.set", { key, value: value ?? null }),
    delete: (key) => host("storage.delete", { key }),
  };
  const request = async <T>(method: string, path: string, { query, body, reason }: RequestOptions = {}) => {
    const values = query && Object.fromEntries(Object.entries(query).map(([key, value]) => [key, [value].flat()]));
    try {
      return await host<T>("discord.request", { method, path, query: values, body, reason });
    } catch (error) {
      throw discordError(error);
    }
  };
  const fetch = async (url: string, { method, headers, body }: FetchOptions = {}) => {
    const answer = await host<{ status: number; headers: Record<string, string[]>; body: string | null }>("fetch", {
      method, url, headers: headers && Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, [value]])),
      body: body && base64(typeof body === "string" ? new TextEncoder().encode(body) : body),
    });
    const pairs = Object.entries(answer.headers).flatMap(([name, values]) => values.map((value): [string, string] => [name, value]));
    const empty = [101, 204, 205, 304].includes(answer.status);
    return new Response(empty ? null : unbase64(answer.body ?? ""), { status: answer.status, headers: pairs });
  };
  return { storage, request, fetch, host };
}

type ToolHandler = (call: ToolCall) => unknown;
const toolHandlers = new Map<string, ToolHandler>();
const toolKey = (ext: string, name: string) => `${ext}/${name}`;

function makeTools(id: string, track: Track): ExtensionContext["tools"] {
  return {
    handle: (name, fn) => {
      const key = toolKey(id, name), handler = fn as ToolHandler;
      toolHandlers.set(key, handler);
      return track(() => { if (toolHandlers.get(key) === handler) toolHandlers.delete(key); });
    },
  };
}

async function runTool({ id, ext, call }: { id: string; ext: string; call: ToolCall }): Promise<void> {
  try {
    const handler = toolHandlers.get(toolKey(ext, call.name));
    if (!handler) throw new Error(`The extension ${ext} is not ready to run this tool.`);
    await ExtensionService.finishTool(id, await handler(call), "");
  } catch (error) {
    await ExtensionService.finishTool(id, null, errorText(error) || "The tool failed.");
  }
}

const NO_SETTINGS: Record<string, unknown> = {};

function makeSettings(id: string, track: Track): ExtensionContext["settings"] {
  return {
    get: () => settingsOf(id, useContributions.getState().extensions) ?? NO_SETTINGS,
    use: () => useContributions((s) => settingsOf(id, s.extensions)) ?? NO_SETTINGS,
    set: (key, value) => ExtensionService.setSetting(id, key, value),
    onChange: (fn) => track(useContributions.subscribe((s, prev) => {
      if (s.extensions === prev.extensions) return;
      const now = settingsOf(id, s.extensions);
      if (now != null && !shallow(now, settingsOf(id, prev.extensions))) deliver(id, fn, now);
    })),
  };
}

function receive(id: string, type: string, fn: (d: GatewayDispatch) => void) {
  return (d: GatewayDispatch) => {
    if (type !== "*" && d.t !== type) return;
    if (d.t !== "CONVERSATION_SUMMARY_UPDATE") return deliver(id, fn, d);
    const { t, s, d: data } = d;
    if (!Number.isSafeInteger(s) || !data || typeof data !== "object" || !("channel_id" in data) || !("guild_id" in data)) return;
    const { channel_id, guild_id } = data;
    if (snowflake(channel_id) && snowflake(guild_id)) deliver(id, fn, { t, s, d: { channel_id, guild_id } });
  };
}

function makeMessages({ manifest }: ExtensionInfo, current: () => void, { messages }: RegistryEnv): RegistryEnv["messages"] {
  const allowed = <A extends unknown[], R>(permission: string, run: (...args: A) => Promise<R>) => async (...args: A) => {
    current();
    if (!manifest.permissions?.includes(permission)) throw new Error(`The manifest lacks the permission ${permission}.`);
    const result = await run(...args);
    current();
    return result;
  };
  return {
    upload: allowed("discord.write", messages.upload),
    sendMessage: allowed("discord.write", messages.sendMessage),
    getReactionUsers: allowed("discord.read", messages.getReactionUsers),
  };
}

function writeGuard({ manifest: { id, permissions } }: ExtensionInfo, current: () => void) {
  return () => {
    current();
    if (!permissions?.includes("discord.write")) throw new Error(`extension ${id} needs the permission discord.write`);
  };
}

function makeContext(info: ExtensionInfo, cleanups: Set<Unsubscribe>, env: RegistryEnv): ExtensionContext {
  const { id } = info.manifest;
  const current = () => {
    const entry = active.get(id);
    if (entry?.cleanups !== cleanups) throw new Error(`extension ${id} is inactive`);
    return entry;
  };
  const track = (un: Unsubscribe): Unsubscribe => {
    const remove = () => {
      if (cleanups.delete(remove)) un();
    };
    cleanups.add(remove);
    return remove;
  };
  const { storage, request, fetch, host } = makeHost(id, current);
  const removeActivity = () => {
    ExtensionService.host(id, "presence.setActivity", { activity: null }).catch((error: unknown) => {
      if (env && useContributions.getState().extensions.some((other) => other.manifest.id === id && other.status === "running")) console.error("[extensions] activity", error);
    });
  };
  const { composer, presence } = env;
  const writable = writeGuard(info, current);
  return {
    id,
    platform,
    data: guarded(env.data, current),
    backend: {
      call: async <T>(method: string, args?: unknown) => {
        current();
        const result = await ExtensionService.call<T>(id, method, args);
        current();
        return result;
      },
      on: <T>(event: string, fn: (payload: T) => void) => {
        current();
        return track(NativeEvents.onExtensionEvent((e) => {
          if (e.ext === id && e.event === event && active.get(id)?.cleanups === cleanups) deliver(id, fn, e.payload as T);
        }));
      },
    },
    discord: {
      request,
      ...makeMessages(info, current, env),
      on: (type, fn, options) => {
        current();
        return track(env.onDispatch(receive(id, type, fn), options?.early));
      },
      onRequest: (fn) => {
        current();
        return track(env.onRequest((sent) => deliver(id, fn, sent)));
      },
    },
    hooks: guarded({ add: (name, fn, options) => track(addHook(id, name, fn, options?.order)), refresh: refreshHooks }, current),
    tools: guarded(makeTools(id, track), current),
    fetch,
    composer: guarded({ ...composer, onDraftsChange: (fn) => track(composer.onDraftsChange(() => deliver(id, fn, undefined))) }, current),
    files: guarded(env.files, current),
    settings: guarded(makeSettings(id, track), current),
    storage,
    services: makeServices(info, track, current),
    guilds: guarded(env.guilds, writable),
    favorites: guarded(env.favorites, writable),
    presence: {
      ...guarded<RegistryEnv["presence"]>({ ...presence, onIdleChange: (fn) => track(presence.onIdleChange((idle) => deliver(id, fn, idle))) }, current),
      setActivity: async (activity) => {
        await host("presence.setActivity", { activity });
        cleanups.delete(removeActivity);
        if (activity) cleanups.add(removeActivity);
      },
    },
    voice: guarded(env.voice, current),
    device: guarded({ getSettings: env.device.getSettings, onSettingsChange: (fn) => track(env.device.onSettingsChange((next) => deliver(id, fn, next))) }, current),
    openChannel: guarded({ open: env.openChannel }, current).open,
    openProfile: guarded({ open: env.openProfile }, current).open,
    navigate: guarded({ navigate: env.navigate }, current).navigate,
    ui: makeUI(id, track, current, writeGuard(info, current), env),
  };
}

let minimumToastMs = 3000;

export function setMinimumToastDuration(ms: number): Unsubscribe {
  const previous = minimumToastMs;
  minimumToastMs = ms;
  return () => { minimumToastMs = previous; };
}

function expireToast(): void {
  const [current] = useContributions.getState().toasts;
  if (!current) return;
  setTimeout(() => {
    useContributions.setState((s) => ({ toasts: s.toasts.filter((t) => t.key !== current.key) }));
    expireToast();
  }, Math.max(minimumToastMs, current.durationMs));
}

export function showToast(message: string, options?: ToastOptions, icon?: ToastEntry["icon"]): void {
  const toast = { key: nextKey(), message, kind: options?.kind ?? "info", icon, durationMs: options?.durationMs ?? 3000 };
  useContributions.setState((s) => ({ toasts: [...s.toasts, toast] }));
  if (useContributions.getState().toasts.length === 1) expireToast();
}

async function loadFrontend(info: ExtensionInfo, registry: RegistryEnv): Promise<Activate | undefined> {
  if (info.frontendUrl == null) return undefined;
  const { default: activate } = await registry.load(info.frontendUrl);
  if (typeof activate !== "function") throw new Error("the frontend must export its activate function as default");
  return activate as Activate;
}

async function loadStyles(info: ExtensionInfo, cleanups: Set<Unsubscribe>): Promise<void> {
  await Promise.all((info.styleUrls ?? []).map((href) => new Promise<void>((resolve) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => {
      console.error(`[extensions] ${info.manifest.id} could not load ${href}`);
      resolve();
    };
    document.head.append(link);
    cleanups.add(() => link.remove());
  })));
}

function failActivation(id: string, failure: FrontendFailure): void {
  deactivate(id);
  useContributions.setState((s) => ({ frontendFailures: new Map(s.frontendFailures).set(id, failure) }));
}

async function activate(
  info: ExtensionInfo,
  cleanups: Set<Unsubscribe>,
  registry: RegistryEnv,
): Promise<boolean> {
  const id = info.manifest.id;
  const current = () => active.get(id)?.cleanups === cleanups;
  try {
    const required = info.dependencies.filter((d) => !d.optional);
    const ready = await Promise.all(required.map((d) => active.get(d.id)?.ready ?? false));
    if (!current()) return false;
    const blocked = ready.indexOf(false);
    if (blocked !== -1) {
      failActivation(id, { status: "blocked", message: `The frontend for ${required[blocked].id} did not start.` });
      return false;
    }
    const [run] = await Promise.all([loadFrontend(info, registry), loadStyles(info, cleanups)]);
    if (!current()) return false;
    const dispose = await run?.(makeContext(info, cleanups, registry));
    const entry = active.get(id);
    if (entry?.cleanups !== cleanups) {
      if (typeof dispose === "function") dispose();
      return false;
    }
    if (typeof dispose === "function") cleanups.add(dispose);
    entry.started = true;
    for (const [name, service] of services) {
      if (service.owner === id && !service.published) {
        service.published = true;
        notifyService(name, id, service.impl);
      }
    }
    return current();
  } catch (err) {
    if (current()) {
      console.error(`[extensions] ${id} failed to activate`, err);
      failActivation(id, { status: "failed", message: err instanceof Error ? err.message : String(err) });
      showToast(`${info.manifest.name} failed to load`, { kind: "error" });
    }
    return false;
  }
}

function deactivate(id: string): void {
  const entry = active.get(id);
  if (entry == null) return;
  active.delete(id);
  const errors: unknown[] = [];
  for (const un of Array.from(entry.cleanups).reverse()) {
    try {
      un();
    } catch (err) {
      errors.push(err);
    }
  }
  entry.cleanups.clear();
  if (errors.length > 0) console.error(new AggregateError(errors, `[extensions] ${id} cleanup failed`));
}

function updateDependencies(list: ExtensionInfo[]): ExtensionInfo[] {
  const providers = new Map(list.map((info) => [info.manifest.id, info]));
  return list.map((info) => {
    const dependencies = currentDependencies(info, providers);
    return dependencies === info.dependencies ? info : { ...info, dependencies };
  });
}

function sync(list: ExtensionInfo[]): void {
  if (!env) return;
  const running = new Set<string>();
  for (const info of list) {
    if (info.status !== "running" || info.dependencies.some((d) => !d.optional && !running.has(d.id))) continue;
    running.add(info.manifest.id);
  }
  const previous = new Map(useContributions.getState().extensions.map((info) => [info.manifest.id, info.frontendUrl]));
  const replaced = new Set(list.filter((info) => active.has(info.manifest.id) && previous.get(info.manifest.id) !== info.frontendUrl).map((info) => info.manifest.id));
  for (const id of Array.from(active.keys()).reverse()) {
    if (!running.has(id) || replaced.has(id)) deactivate(id);
  }
  const { frontendFailures } = useContributions.getState();
  let retained: Map<string, FrontendFailure> | undefined;
  for (const id of frontendFailures.keys()) {
    if (!running.has(id) || replaced.has(id)) (retained ??= new Map(frontendFailures)).delete(id);
  }
  const failures = retained ?? frontendFailures;
  useContributions.setState({ extensions: list, frontendFailures: failures });
  refreshHooks();
  for (const info of list) {
    const id = info.manifest.id;
    if (!running.has(id) || active.has(id) || failures.has(id)) continue;
    const cleanups = new Set<Unsubscribe>();
    active.set(id, { cleanups, started: false, ready: activate(info, cleanups, env) });
  }
}

export function initExtensions(e: RegistryEnv): Unsubscribe {
  env = e;
  const stopOptions = watchClientOptions();
  const reload = () => refreshExtensions().catch((err: unknown) => {
    if (env !== e) return;
    console.error("[extensions] loading failed", err);
    showToast("Could not load extensions", { kind: "error" });
  });
  const off = NativeEvents.onExtensionEvent((ev) => {
    if (ev.ext !== "") return;
    if (ev.event === "list") return void reload();
    if (ev.event === "tool") return void runTool(ev.payload as Parameters<typeof runTool>[0]).catch((err: unknown) => console.error("[extensions] tool", err));
    const info = ev.payload as ExtensionInfo;
    const { id } = info.manifest;
    pendingList?.set(id, info);
    const list = useContributions.getState().extensions;
    if (pendingList && !list.length) return;
    const i = list.findIndex((x) => x.manifest.id === id);
    sync(updateDependencies(i < 0 ? [...list, info] : list.with(i, info)));
  });
  void reload();
  return () => {
    off();
    stopOptions();
    if (env !== e) return;
    env = null;
    pendingList = null;
    for (const id of Array.from(active.keys()).reverse()) deactivate(id);
    useContributions.setState(useContributions.getInitialState());
  };
}

export async function refreshExtensions(): Promise<void> {
  if (!env) return;
  const changes = new Map<string, ExtensionInfo>();
  pendingList = changes;
  try {
    const list = await ExtensionService.list();
    if (pendingList !== changes) return;
    sync(changes.size ? updateDependencies(list.map((info) => changes.get(info.manifest.id) ?? info)) : list);
  } finally {
    if (pendingList === changes) pendingList = null;
  }
}

export function slotEntries<S extends SlotName>(slots: StoredSlot[], slot: S): SlotEntry<S>[] {
  return slots
    .filter((e) => e.slot === slot)
    .toSorted((a, b) => a.order - b.order)
    .map((e) => ({ key: e.key, ext: e.ext, order: e.order, component: e.component as ComponentType<SlotProps[S]> }));
}

export function menuItems<T extends ContextMenuTarget>(
  menus: StoredMenu[],
  target: T,
  ctx: ContextMenuTargets[T],
): ItemEntry[] {
  const items: ItemEntry[] = [];
  for (const menu of menus) {
    if (menu.target !== target) continue;
    const item = menu.resolve(ctx);
    if (item) items.push(item);
  }
  return items;
}
