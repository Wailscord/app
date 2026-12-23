"use strict";
const guest = new URL(guestURL);
if (window !== top || location.href !== "about:blank" || window.origin !== "null" || guest.origin !== guestOrigin) return false;
const frame = document.createElement("iframe");
frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
frame.allow = "camera 'none'; microphone 'none'; display-capture 'none'; geolocation 'none'; fullscreen 'none'; payment 'none'";
frame.referrerPolicy = "no-referrer";
const send = packet => window.webkit.messageHandlers.activity.postMessage(packet);
const shim = guest.searchParams.get("discord_shim") === "2"
  ? createActivityShim(frame, guestOrigin, audible => send(audible ? "audible" : "silent"))
  : undefined;
if (shim) {
  shim.setMuted(muted);
  shim.activate();
  window.addEventListener("pagehide", shim.reset, { once: true });
}
window.setActivityMuted = value => {
  shim?.setMuted(value);
  return true;
};
frame.addEventListener("load", () => send("loaded"));
frame.addEventListener("error", () => send("failed"));
window.addEventListener("message", event => {
  if (!Array.isArray(event.data)) return shim?.hello(event);
  if (!frame.isConnected || !event.source || event.source !== frame.contentWindow || event.origin !== guestOrigin || event.data.length > limit) return;
  let packet;
  try {
    const [op, command] = event.data;
    const attachments = command?.args?.attachments;
    if (op === 1 && event.data.length === 2 && command?.cmd === "SHARE_CONTENT" && Array.isArray(attachments) && attachments.length) {
      const files = [];
      if (attachments.length <= 10) {
        for (const file of attachments) {
          if (typeof file?.data !== "string" || !file.data.length || file.data.length > 14_000_000 || /[^\t\n\f\r -~]/.test(file.data)) break;
          files.push(file.data);
        }
      }
      if (files.length === attachments.length) {
        for (const file of attachments) delete file.data;
        const manifest = JSON.stringify(event.data);
        if (manifest.length <= limit) send({ manifest, files });
        return;
      }
      packet = JSON.stringify([1, { cmd: command.cmd, nonce: command.nonce, args: {} }]);
    } else {
      packet = JSON.stringify(event.data);
    }
  } catch {
    return;
  }
  if (packet.length <= limit) send(packet);
});
window.setActivityPassive = passive => {
  if (!frame.isConnected || !("inert" in frame)) return false;
  if (passive) frame.blur();
  frame.inert = passive;
  frame.style.pointerEvents = passive ? "none" : "auto";
  return true;
};
window.addEventListener("dblclick", event => {
  if (event.isTrusted && frame.inert) send("expand");
});
window.postToActivity = packet => {
  if (!frame.isConnected || !frame.contentWindow) return false;
  frame.contentWindow.postMessage(JSON.parse(packet), guestOrigin);
  return true;
};

const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
function placeTooltip(box, caret, hint) {
  const { position = "top", align = "center" } = hint;
  const horizontal = position === "left" || position === "right";
  const x = clamp(hint.x, 0, innerWidth), y = clamp(hint.y, 0, innerHeight);
  const { width, height } = box.getBoundingClientRect();
  const anchor = horizontal ? x : y;
  const space = (horizontal ? innerWidth : innerHeight) - anchor;
  const extent = horizontal ? width : height;
  let before = position === "top" || position === "left";
  if ((before ? anchor : space) < extent + 12) before = anchor >= space;
  const offset = before ? -extent - 8 : 8;
  const fraction = align === "left" || align === "top" ? 0 : align === "right" || align === "bottom" ? 1 : 0.5;
  const left = clamp(x + (horizontal ? offset : -width * fraction), 4, innerWidth - width - 4);
  const top = clamp(y + (horizontal ? -height * fraction : offset), 4, innerHeight - height - 4);
  box.style.left = left + "px";
  box.style.top = top + "px";
  const edge = before ? "100%" : "0";
  caret.style.left = horizontal ? edge : clamp(x - left, 9, width - 9) + "px";
  caret.style.top = horizontal ? clamp(y - top, 9, height - 9) + "px" : edge;
}

function appendKeys(content, shortcut) {
  const keys = { ctrl: "⌃", cmd: "⌘", mod: "⌘", alt: "⌥", shift: "⇧", enter: "⏎", return: "⏎", backspace: "⌫",
    left: "◀", right: "▶", up: "▲", down: "▼", escape: "Esc", esc: "Esc", plus: "+", pageup: "Page Up", pagedown: "Page Down", "any-character": "Any" };
  for (const key of shortcut.split("+")) {
    if (!key) continue;
    const cap = document.createElement("kbd");
    cap.style.cssText = "border:1px solid currentColor;border-radius:4px;padding:1px 4px;font:500 .9em system-ui;max-width:100%;box-sizing:border-box";
    cap.textContent = Object.hasOwn(keys, key) ? keys[key] : key;
    content.append(cap);
  }
}

function appearance(prefs) {
  const theme = prefs.get("theme");
  const scale = clamp(Number(prefs.get("font_scale")) || 100, 1, 500);
  return {
    font: `500 ${14 * scale / 100}px/1.2 system-ui`,
    color: theme === "light" ? "#2e2e34" : "#f3f3f4",
    background: theme === "light" ? "white" : theme === "midnight" ? "#0a0a0c" : theme === "darker" ? "#242429" : "#393a41",
    borderColor: prefs.get("high_contrast") === "true" || prefs.get("forced_colors") === "true" ? "currentColor" : "#8884",
  };
}
const theme = appearance(guest.searchParams);

function tooltipBox(hint) {
  const box = document.createElement("div");
  const caret = document.createElement("span");
  const content = document.createElement("div");
  const text = document.createElement("bdi");
  box.setAttribute("role", "tooltip");
  box.style.cssText = "position:fixed;pointer-events:none;user-select:none;border:1px solid #8884;border-radius:8px;box-shadow:0 4px 12px #0004;" +
    "width:max-content;max-width:min(190px,100vw - 8px);box-sizing:border-box;overflow-wrap:anywhere";
  Object.assign(box.style, theme);
  caret.style.cssText = "position:absolute;width:8px;height:8px;transform:translate(-50%,-50%) rotate(45deg);background:inherit";
  content.style.cssText = "display:flex;align-items:center;flex-wrap:wrap;gap:4px;padding:8px 12px;max-height:calc(100vh - 10px);box-sizing:border-box;overflow:hidden";
  text.textContent = hint.text;
  content.append(text);
  if (hint.shortcut) appendKeys(content, hint.shortcut);
  box.append(caret, content);
  document.body.append(box);
  placeTooltip(box, caret, hint);
  return box;
}

let tooltip, expiry;
function hideTooltip() {
  if (!tooltip) return;
  clearTimeout(expiry);
  tooltip.remove();
  tooltip = undefined;
}
window.setActivityTooltip = packet => {
  hideTooltip();
  const hint = packet === null ? null : JSON.parse(packet);
  if (hint && frame.isConnected && !document.hidden) {
    tooltip = tooltipBox(hint);
    expiry = setTimeout(hideTooltip, 8000);
  }
  return true;
};
window.addEventListener("resize", hideTooltip);
document.addEventListener("visibilitychange", hideTooltip);
frame.src = guestURL;
document.body.append(frame);
return true;
