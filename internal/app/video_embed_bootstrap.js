"use strict";
if (window !== top || location.origin !== appOrigin) return false;
const url = new URL(playerURL);
const origin = url.origin;
const tiktok = origin === "https://www.tiktok.com";
if (!tiktok && origin !== "https://www.youtube-nocookie.com") return false;
const frame = document.createElement("iframe");
frame.id = "video";
frame.title = tiktok ? "TikTok" : "YouTube";
frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation");
const presentation = fullscreen ? "fullscreen; picture-in-picture" : "fullscreen 'none'; picture-in-picture 'none'";
frame.allow = "autoplay; encrypted-media; " + presentation + (tiktok ? "" : "; clipboard-write; web-share") + "; camera 'none'; microphone 'none'; display-capture 'none'; geolocation 'none'; payment 'none'";
frame.referrerPolicy = tiktok ? "no-referrer" : "strict-origin-when-cross-origin";
const send = event => window.webkit.messageHandlers.videoEmbed.postMessage(event);
let ready = false, previous, paused = !autoplay;
function report(state) {
  const next = state === 1 ? "playing" : state === 0 ? "ended" :
    state === 2 || state === -1 || (!tiktok && state === 5) ? "paused" : undefined;
  if (next && previous !== next) {
    previous = next;
    send(next);
  }
}
function fromPlayer(event) {
  return event.origin === origin && event.source && event.source === frame.contentWindow;
}

if (tiktok) {
  const command = type => frame.contentWindow.postMessage({ type, "x-tiktok-player": true }, origin);
  window.pauseVideoEmbed = () => {
    paused = true;
    if (ready) command("pause");
  };
  window.addEventListener("message", event => {
    const data = event.data;
    if (!fromPlayer(event) || !data || typeof data !== "object" || data["x-tiktok-player"] !== true) return;
    if (data.type === "onPlayerError" || data.type === "onError") return send("failed");
    if (!ready && data.type === "onPlayerReady") {
      ready = true;
      send("ready");
      command(paused ? "pause" : "play");
    } else if (ready && data.type === "onStateChange") report(data.value);
  });
} else {
  const post = message => frame.contentWindow.postMessage(JSON.stringify({ ...message, id: frame.id, channel: "widget" }), origin);
  const command = (func, ...args) => post({ event: "command", func, args });
  function subscribe() {
    command("addEventListener", "onStateChange");
    command("addEventListener", "onError");
  }
  function listen() {
    if (ready) return;
    post({ event: "listening" });
    subscribe();
  }
  window.pauseVideoEmbed = () => {
    paused = true;
    command("pauseVideo");
  };
  window.addEventListener("message", event => {
    if (!fromPlayer(event)) return;
    let data = event.data;
    if (typeof data === "string") {
      if (data.length > 65536) return;
      try { data = JSON.parse(data); } catch { return; }
    }
    if (!data || typeof data !== "object") return;
    if (data.event === "onError") return send("failed");
    const delivery = (data.event === "initialDelivery" || data.event === "infoDelivery") &&
      data.info != null && typeof data.info === "object" && !Array.isArray(data.info);
    if (!ready && (data.event === "onReady" || data.event === "alreadyInitialized" || delivery)) {
      ready = true;
      clearInterval(retry);
      subscribe();
      if (paused) command("pauseVideo");
      send("ready");
    }
    report(data.event === "onStateChange" ? data.info : delivery ? data.info.playerState : undefined);
  });
  frame.addEventListener("load", listen, { once: true });
  const retry = setInterval(listen, 1000);
  url.search = options;
  url.searchParams.set("autoplay", autoplay ? "1" : "0");
  url.searchParams.set("origin", appOrigin);
}
frame.addEventListener("error", () => send("failed"));
frame.src = url.href;
document.body.append(frame);
return true;
