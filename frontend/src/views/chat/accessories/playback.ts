import { safeURL } from "@/utils/externalURL";

type Player = Pick<HTMLMediaElement, "pause">;
export type PlaybackObserver = (player: Player, playing: boolean) => void;
let active: Player | undefined;

export function playback(player: Player, playing: boolean) {
  if (!playing) {
    if (active === player) active = undefined;
  } else if (active !== player) {
    const previous = active;
    active = player;
    previous?.pause();
  }
}

type Provider = "soundcloud" | "vimeo";

function playerURL(raw: string) {
  if (!raw || raw.includes("\\")) return;
  const url = safeURL(raw);
  if (url?.protocol === "https:" && !url.port && !url.username && !url.password) return url;
}

function youTubeEmbedId(url: URL) {
  if (/^(?:www\.)?youtube(?:-nocookie)?\.com$/.test(url.hostname)) return /^\/embed\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
}

export function youTubeLinkId(raw: string) {
  const url = playerURL(raw);
  if (!url) return;
  if (url.hostname === "youtu.be") return /^\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
  if (/^(?:(?:www|m)\.)?youtube\.com$/.test(url.hostname)) {
    if (url.pathname === "/watch") {
      const ids = url.searchParams.getAll("v");
      if (ids.length === 1 && /^[\w-]{11}$/.test(ids[0])) return ids[0];
      return;
    }
    const match = /^\/(?:v|u\/\w|shorts|live)\/([\w-]{11})\/?$/.exec(url.pathname);
    if (match) return match[1];
  }
  return youTubeEmbedId(url);
}

function seconds(value: string | null) {
  return value && /^\d{1,10}$/.test(value) && Number(value) <= 2147483647 ? Number(value) : 0;
}

export function embedPlayer(raw: string) {
  const url = playerURL(raw);
  if (!url) return;
  const videoId = youTubeEmbedId(url);
  if (videoId) {
    const start = seconds(url.searchParams.get("start"));
    const end = seconds(url.searchParams.get("end"));
    return { provider: "youtube" as const, videoId, start, end: end > start ? end : 0 };
  }
  if (url.hostname === "www.tiktok.com") {
    const post = /^\/player\/v1\/([1-9]\d{0,19})\/?$/.exec(url.pathname)?.[1];
    if (!post || post.length === 20 && post > "18446744073709551615") return;
    return { provider: "tiktok" as const, videoId: post, start: 0, end: 0 };
  }
  let provider: Provider;
  if (url.hostname === "w.soundcloud.com" && /^\/player\/?$/.test(url.pathname)) provider = "soundcloud";
  else if (url.hostname === "player.vimeo.com" && /^\/video\/\d+\/?$/.test(url.pathname)) {
    provider = "vimeo";
    url.searchParams.set("autoplay", "1");
  } else return;
  return {
    provider,
    src: url.href,
    ref: (frame: HTMLIFrameElement | null, report?: PlaybackObserver) => frame ? connect(frame, url.origin, provider, report) : undefined,
  };
}

function connect(frame: HTMLIFrameElement, origin: string, provider: Provider, report?: PlaybackObserver) {
  const soundcloud = provider === "soundcloud";
  let retry: number | undefined;
  let playing = false;

  function command(method: string, value: string | null = null) {
    frame.contentWindow?.postMessage(JSON.stringify({ method, value }), origin);
  }
  const player = { pause: () => command("pause") };
  function update(next: boolean) {
    if (next === playing) return;
    playing = next;
    playback(player, next);
    report?.(player, next);
  }
  function subscribe() {
    command("addEventListener", "play");
    command("addEventListener", "pause");
    command("addEventListener", soundcloud ? "finish" : "ended");
  }
  function listen() {
    if (soundcloud) command("addEventListener", "ready");
    subscribe();
  }
  function load() {
    clearInterval(retry);
    listen();
    if (provider !== "vimeo") retry = window.setInterval(listen, 1000);
  }
  function receive(event: MessageEvent) {
    if (event.origin !== origin || !event.source || event.source !== frame.contentWindow) return;
    let data = event.data;
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch { return; }
    }
    if (!data || typeof data !== "object") return;
    const action = soundcloud ? data.method : data.event;
    if (action === "ready") {
      clearInterval(retry);
      subscribe();
    } else if (action === "play") update(true);
    else if (action === "pause" || action === (soundcloud ? "finish" : "ended")) update(false);
  }

  window.addEventListener("message", receive);
  frame.addEventListener("load", load);
  load();
  return () => {
    clearInterval(retry);
    window.removeEventListener("message", receive);
    frame.removeEventListener("load", load);
    update(false);
  };
}
