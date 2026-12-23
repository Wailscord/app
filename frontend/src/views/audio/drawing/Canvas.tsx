import { memo, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { WindowImage } from "@/components/common/WindowImage";
import { t } from "@/i18n";
import { PencilIcon } from "@/icons";
import { emojiImageURL } from "@/markdown/emojiImage";
import type { DrawingEvent, DrawingPoint } from "@/platform/types";
import { useParticipantAudio } from "@/stores/participantAudio";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUserId, useUser, useUserStore } from "@/stores/user";
import { animateEmoji, useUserSetting } from "@/stores/userSettings";
import { emojiURL, userAvatarURL } from "@/utils/cdn";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import type { DrawingChannel, DrawingTool } from "./channel";
import { Artist, color, drawable, type Position } from "./effects";
import { Gestures, type Source } from "./gestures";
import { contain, painter, type Paint, type Size } from "./paint";
import "./canvas.css";

interface Props {
  channel: DrawingChannel;
  surface: RefObject<Source | null>;
  tool?: DrawingTool;
  openStamps?(): void;
  ping(): void;
}

interface Marker {
  sender: string;
  point: DrawingPoint;
  position: Position;
  pencil?: boolean;
}

const Icon = memo(function Icon({ sender, point, position, pencil, animate }: Marker & { animate: boolean }) {
  const hidden = useStreamerMode(hidePersonalInformation);
  const user = useUser(hidden ? null : sender);
  const { emoji, kind, strokeId } = point;
  const [offset] = useState(point.stampElapsed ?? 0);
  const size = kind === 3 || kind === 4 ? point.stampSize ?? 16 : 16;
  let src: string | undefined;
  if (emoji) src = "id" in emoji ? emojiURL(emoji.id, animate && emoji.animated, kind >= 3 ? 88 : 32) : emojiImageURL(emoji.unicode);
  else if (user) src = userAvatarURL(user, false, 32);
  const style = {
    left: `${position.x * 100}%`, top: `${position.y * 100}%`, "--size": `${size}px`,
    background: emoji ? undefined : color(point), borderColor: point.outlineWhite ? "white" : "black",
    "--pressure": (size - 16) / 72,
    "--phase": `${parseInt(strokeId.slice(-4), 16) % 360}rad`,
    "--offset": `${-offset}ms`,
  } as CSSProperties;
  return <>
    {pencil && <span className="drawingPencil" style={{ left: style.left, top: style.top }}><PencilIcon size="md" /></span>}
    <span className="drawingMarker" data-kind={kind} data-pencil={pencil} data-emoji={!!emoji} style={style}>
      {src && <WindowImage src={src} alt="" draggable={false} />}
    </span>
  </>;
});

function markers(users: Map<string, Artist>) {
  const result: Marker[] = [];
  for (const [sender, artist] of users) {
    artist.changed = false;
    let growing = false;
    for (const { point } of artist.stamps.values()) {
      result.push({ sender, point, position: point });
      if (point.kind === 4) growing = true;
    }
    let ping: DrawingPoint | undefined;
    for (const mark of artist.pings.values()) ping = mark.point;
    const cursor = !growing && !artist.cursor?.point.end ? artist.cursor?.point : undefined;
    const point = ping ?? cursor, position = cursor ?? ping;
    if (point && position) result.push({ sender, point, position, pencil: !!cursor && artist.pencil });
  }
  return result;
}

function muted(id: string) {
  return isBlockedOrIgnored(id) || useParticipantAudio.getState().users.get(id)?.muted;
}

interface Session extends Omit<Props, "surface" | "tool"> {
  openStamps(): void;
  source: Source;
  canvas: HTMLCanvasElement;
  layer: HTMLDivElement;
  view: Window & typeof globalThis;
  account: string;
  render(markers: Marker[]): void;
  reduced(): boolean;
}

class Drawing {
  private users = new Map<string, Artist>();
  private paint: Paint;
  private timer?: number;
  private size?: Size;
  private animation?: number;
  private input?: Gestures;
  private dirty = false;
  private disposed = false;

  constructor(private session: Session) {
    this.paint = painter(session.canvas, session.view);
  }

  mount() {
    const { channel, canvas, view, source } = this.session;
    const controller = new view.AbortController();
    const { signal } = controller;
    const observer = new view.ResizeObserver(this.wake);
    observer.observe(canvas);
    const pixels = new view.MutationObserver(this.frame);
    if ("videoWidth" in source) source.addEventListener("resize", this.frame, { signal });
    else pixels.observe(source, { attributes: true, attributeFilter: ["width", "height"] });
    canvas.ownerDocument.addEventListener("visibilitychange", this.reset, { signal });
    const unsubscribe = channel.subscribe(this.receive);
    const restrictions = [useRelationshipStore, useParticipantAudio].map(store => store.subscribe(() => {
      for (const id of this.users.keys()) if (muted(id)) {
        this.users.delete(id);
        this.dirty = true;
      }
      if (this.dirty) this.wake();
    }));
    return () => {
      this.disposed = true;
      unsubscribe();
      for (const stop of restrictions) stop();
      controller.abort();
      pixels.disconnect();
      observer.disconnect();
      this.input?.detach();
      if (this.animation != null) view.cancelAnimationFrame(this.animation);
      view.clearTimeout(this.timer);
      canvas.width = 0;
      this.session.render([]);
    };
  }

  select(tool?: DrawingTool) {
    this.input?.detach();
    const { canvas } = this.session;
    if (!tool && canvas.ownerDocument.activeElement === canvas) canvas.blur();
    this.input = tool && new Gestures({ ...this.session, frame: this.frame,
      cursor: point => {
        const local = this.artist(this.session.account);
        local.local = true;
        local.pencil = tool.tool === "pencil";
        local.cursor = point && { point, time: this.session.view.performance.now() };
        local.changed = true;
        this.wake();
      },
      discard: id => {
        if (this.users.get(this.session.account)?.stamps.delete(id)) {
          this.dirty = true;
          this.wake();
        }
      },
    }, tool);
  }

  private artist(id: string) {
    let artist = this.users.get(id);
    if (!artist) {
      if (this.users.size >= 128) {
        for (const sender of this.users.keys()) {
          if (sender === this.session.account) continue;
          this.users.delete(sender);
          this.dirty = true;
          break;
        }
      }
      artist = new Artist();
      this.users.set(id, artist);
    }
    return artist;
  }

  private receive = (event: DrawingEvent) => {
    const { account, view, ping } = this.session;
    if (!drawable(event) || muted(event.senderId) || event.kind === 1 && event.senderId === account || !this.frame()) return;
    if (!this.artist(event.senderId).add(event, view.performance.now())) return;
    if (event.kind === 2) ping();
    this.wake();
  };

  private reset = () => {
    this.input?.cancel();
    this.session.view.clearTimeout(this.timer);
    for (const artist of this.users.values()) {
      artist.stamps.clear();
      artist.pings.clear();
      artist.trails.clear();
      artist.cursor = undefined;
    }
    this.session.canvas.width = 0;
    this.session.render([]);
  };

  private frame = () => {
    const { canvas, source, account } = this.session;
    if (this.disposed || canvas.ownerDocument.hidden || !canvas.isConnected || !source.isConnected || getCurrentUserId() !== account) return;
    const width = "videoWidth" in source ? source.videoWidth : source.width;
    const height = "videoHeight" in source ? source.videoHeight : source.height;
    if (!this.size || this.size.width !== width || this.size.height !== height) {
      this.size = { width, height };
      this.reset();
    }
    if (width > 0 && height > 0 && width <= 65535 && height <= 65535) return this.size;
  };

  private wake = () => {
    if (this.disposed || this.animation != null) return;
    this.session.view.clearTimeout(this.timer);
    this.animation = this.session.view.requestAnimationFrame(this.draw);
  };

  private draw = () => {
    this.animation = undefined;
    const { canvas, layer, view, render, reduced } = this.session;
    const frame = this.frame();
    if (!frame) return this.reset();
    const tile = canvas.getBoundingClientRect();
    if (!tile.width || !tile.height) return this.reset();
    const box = contain(tile, frame);
    const now = view.performance.now();
    let next = Infinity;
    for (const artist of this.users.values()) {
      next = Math.min(next, artist.advance(now));
      this.dirty ||= artist.changed;
    }
    if (this.dirty) {
      render(markers(this.users));
      this.dirty = false;
    }
    layer.style.inset = `${box.top}px ${box.left}px`;
    this.paint(this.users, tile, box, now, reduced());
    if (next <= now) this.wake();
    else if (Number.isFinite(next)) this.timer = view.setTimeout(this.wake, next - now);
  };
}

export function DrawingCanvas({ channel, surface, tool, openStamps, ping }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const drawing = useRef<Drawing>(undefined);
  const account = useUserStore(state => state.currentUserId);
  const [icons, render] = useState<Marker[]>([]);
  const reduced = useReducedMotion();
  const animate = useUserSetting(animateEmoji) && !reduced;
  const reducedMotion = useEffectEvent(() => reduced);
  const sound = useEffectEvent(ping);
  const open = useEffectEvent(() => openStamps?.());
  useLayoutEffect(() => {
    const view = canvas.current?.ownerDocument.defaultView;
    if (!view || !account || !canvas.current || !layer.current || !surface.current) return;
    const current = new Drawing({ view, channel, account, render, canvas: canvas.current, layer: layer.current,
      source: surface.current, reduced: reducedMotion, ping: sound, openStamps: open });
    drawing.current = current;
    const unmount = current.mount();
    return () => {
      drawing.current = undefined;
      unmount();
    };
  }, [channel, surface, account]);
  const emoji = tool?.emoji;
  const selection = emoji && ("id" in emoji ? `${emoji.id}:${emoji.animated}` : emoji.unicode);
  useLayoutEffect(() => {
    drawing.current?.select(tool);
  }, [channel, surface, account, tool?.tool, tool?.color, selection]);
  return <div className="drawingLayer" data-active={!!tool} data-reduced={reduced}>
    <canvas className="drawingCanvas" ref={canvas} aria-hidden={!tool} aria-label={tool && t("SdXXOA")} tabIndex={tool ? -1 : undefined} />
    <div className="drawingMarkers" ref={layer} aria-hidden>
      {icons.map(icon => <Icon key={`${icon.sender}:${icon.point.kind}:${icon.point.strokeId}`} {...icon} animate={animate} />)}
    </div>
  </div>;
}
