import { createStore } from "zustand/vanilla";
import { closeDocumentMenu } from "@/components/common/menu/host";
import { isMock } from "@/platform/native";
import { readJSON, writeJSON } from "@/stores/core";

interface Bounds { width: number; height: number; x: number; y: number; alwaysOnTop: boolean }
type Command = "closed" | "focus" | "main" | "pin" | "unpin" | "title" | "fullscreen" | "expanded" | "restored";
interface CallWindow extends Window {
  webkit?: { messageHandlers?: { callWindow?: { postMessage(command: Command): Promise<boolean> } } };
}

const STORE = "PopoutWindowStore";
const CALL = "DISCORD_CHANNEL_CALL_POPOUT";

function settings(): Record<string, Bounds> {
  return readJSON<Record<string, Bounds> | null>(STORE, null) ?? {};
}

export function placement(key: string) {
  const saved = settings()[key];
  const width = Number.isSafeInteger(saved?.width) && saved.width >= 320 ? saved.width : 854;
  const height = Number.isSafeInteger(saved?.height) && saved.height >= 180 ? saved.height : 480;
  const left = Number.isSafeInteger(saved?.x) ? saved.x : Math.round(window.screenX + (window.outerWidth - width) / 2);
  const top = Number.isSafeInteger(saved?.y) ? saved.y : Math.round(window.screenY + (window.outerHeight - height) / 2);
  return { features: `popup=yes,resizable=yes,width=${width},height=${height},left=${left},top=${top}`, pinned: saved?.alwaysOnTop === true };
}

function save(key: string, value: Bounds) {
  const entries = settings();
  delete entries[key];
  entries[key] = value;
  const tiles = Object.keys(entries).filter(k => k !== CALL);
  for (let i = 0; i < tiles.length - 64; i++) delete entries[tiles[i]];
  writeJSON(STORE, entries);
}

function textFaces(doc: Document, sheet: CSSStyleSheet, signal: AbortSignal) {
  for (const rule of sheet.cssRules) {
    if (!(rule instanceof CSSFontFaceRule)) continue;
    const family = rule.style.fontFamily.replaceAll(/["']/g, "");
    const weight = rule.style.fontWeight;
    if (family !== "gg sans" || rule.style.fontStyle !== "normal" || !document.fonts.check(`${weight} 16px "gg sans"`)) continue;
    const asset = rule.style.getPropertyValue("src").match(/url\(["']?(\/dmedia\/discord\.com\/assets\/[a-f\d]+\.woff2)["']?\)/)?.[1];
    if (!asset) continue;
    void fetch(asset, { signal, redirect: "error" }).then(async response => {
      if (!response.ok) return;
      const bytes = await response.arrayBuffer();
      if (!signal.aborted) doc.fonts.add(new FontFace(family, bytes, { weight }));
    }).catch(error => { if (!signal.aborted) console.warn("[calls] Could not load window typeface", error); });
  }
}

function prepare(doc: Document) {
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src blob: data:; media-src blob:; base-uri 'none'; form-action 'none'";
  doc.head.append(policy);
  const style = doc.createElement("style");
  const css: string[] = [];
  const controller = new AbortController();
  for (const sheet of document.styleSheets) {
    if (sheet.disabled || sheet.href && new URL(sheet.href).origin !== location.origin) continue;
    if (sheet.ownerNode instanceof HTMLStyleElement) css.push(sheet.ownerNode.textContent);
    else for (const rule of sheet.cssRules) css.push(rule.cssText);
    if (!isMock) textFaces(doc, sheet, controller.signal);
  }
  style.textContent = css.join("\n");
  doc.head.append(style);
  const root = document.documentElement;
  const sync = () => {
    const html = doc.documentElement;
    html.dir = root.dir;
    html.lang = root.lang;
    const keyboard = html.classList.contains("keyboard-mode");
    html.className = root.className;
    html.classList.toggle("keyboard-mode", keyboard);
    html.classList.toggle("mouse-mode", !keyboard);
    html.classList.remove("theme-light", "theme-darker", "theme-midnight");
    html.classList.add("theme-dark", "theme-onyx", "callWindow");
  };
  sync();
  const { signal } = controller;
  doc.addEventListener("keydown", event => {
    if (event.key === "Tab") doc.documentElement.classList.replace("mouse-mode", "keyboard-mode");
  }, { signal });
  doc.addEventListener("pointerdown", () => doc.documentElement.classList.replace("keyboard-mode", "mouse-mode"), { signal });
  const observer = new MutationObserver(sync);
  observer.observe(root, { attributes: true, attributeFilter: ["lang", "dir", "class"] });
  const mount = doc.createElement("div");
  mount.className = "callWindowMount";
  doc.body.append(mount);
  return { mount, dispose() { controller.abort(); observer.disconnect(); } };
}

export type Surface = NonNullable<ReturnType<typeof openSurface>>;

export function openSurface(key: string, onClose: () => void) {
  const { features, pinned } = placement(key);
  const view: CallWindow | null = window.open("about:blank", "_blank", features);
  if (!view) return;
  const doc = view.document;
  view.opener = null;
  const host = view.webkit?.messageHandlers?.callWindow;
  if (!isMock && !host || view.location.href !== "about:blank" || !doc.body) { view.close(); return; }
  const { mount, dispose } = prepare(doc);
  let done = false;
  let alwaysOnTop = false;
  let pending = false;
  let last: Bounds | undefined;
  const mode = createStore<"normal" | "full" | "unavailable">(() => "normal");
  const denied = () => { if (!done) mode.setState("unavailable"); };
  const updateFull = () => mode.setState(doc.fullscreenElement ? "full" : "normal");
  async function observeMode() {
    if (!host) return;
    while (!done) {
      const full = await host.postMessage(mode.getState() === "full" ? "restored" : "expanded");
      if (!done) mode.setState(full ? "full" : "normal");
    }
  }
  function toggleFullscreen() {
    if (done || mode.getState() === "unavailable") return;
    if (host) void host.postMessage("fullscreen").catch(denied);
    else if (doc.fullscreenEnabled) void (doc.fullscreenElement ? doc.exitFullscreen() : doc.documentElement.requestFullscreen()).catch(denied);
  }
  function measure() {
    if (done || !view || view.closed || view.document !== doc || doc.fullscreenElement || mode.getState() === "full" ||
        !view.innerWidth || !view.innerHeight) return;
    last = { x: view.screenX, y: view.screenY, width: view.innerWidth, height: view.innerHeight, alwaysOnTop };
  }
  const close = () => {
    if (done) return;
    measure();
    done = true;
    dispose();
    view.removeEventListener("resize", measure);
    doc.removeEventListener("fullscreenchange", updateFull);
    view.removeEventListener("pagehide", close);
    view.removeEventListener("beforeunload", close);
    window.removeEventListener("pagehide", close);
    closeDocumentMenu(doc);
    if (!view.closed) view.close();
    onClose();
    if (last) save(key, { ...last, alwaysOnTop });
  };
  const pin = async (value: boolean) => {
    if (done || pending || !host) return alwaysOnTop;
    pending = true;
    try { alwaysOnTop = await host.postMessage(value ? "pin" : "unpin"); }
    catch { close(); }
    finally { pending = false; }
    return alwaysOnTop;
  };
  measure();
  view.addEventListener("resize", measure);
  view.addEventListener("pagehide", close);
  view.addEventListener("beforeunload", close);
  window.addEventListener("pagehide", close);
  if (host) {
    void host.postMessage("closed").then(close, close);
    void observeMode().catch(denied);
  } else doc.addEventListener("fullscreenchange", updateFull);
  return {
    mount, view, close, pin, canPin: !!host, pinned, mode, toggleFullscreen, canExpand: !!host || doc.fullscreenEnabled,
    title(value: string) {
      doc.title = value;
      if (host) void host.postMessage("title").catch(close);
    },
    focus(parent = false) {
      if (host) void host.postMessage(parent ? "main" : "focus").catch(close);
      else (parent ? window : view).focus();
    },
  };
}
