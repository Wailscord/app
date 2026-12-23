import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Modal, Slider, Text, Tooltip } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { ImageIcon, RotateIcon } from "@/icons";
import { animatedImage } from "@/utils/imageType";
import { center, cropArea, drawCrop, outputSize, rasterArea, ratios, type CropArea, type CropKind } from "./geometry";
import "./imageCrop.css";

function cropStill(image: HTMLImageElement, area: CropArea, kind: CropKind) {
  const canvas = document.createElement("canvas");
  const size = outputSize(area, kind);
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error(t("EaD/yr"));
  drawCrop(context, image, image.naturalWidth, image.naturalHeight, area);
  const data = canvas.toDataURL("image/png");
  if (data === "data:,") throw new Error(t("EaD/yr"));
  return data;
}

function CropControls({ value, change, disabled, area, width, height }: {
  value: typeof center; change(value: typeof center): void; disabled: boolean; area: CropArea; width: number; height: number;
}) {
  const share = (hidden: number, full: number) => Math.round(hidden / full * 100);
  return <>
    <div className="imageCropZoom">
      <ImageIcon size="xs" aria-hidden />
      <Slider aria-label={t("EqiCcq")} aria-valuetext={t("GHwBy5", { percent: Math.round(value.zoom * 100) })}
        min={1} max={2} step={0.025} value={value.zoom} disabled={disabled} onChange={(zoom) => change({ ...value, zoom })} />
      <ImageIcon size="md" aria-hidden />
      <Tooltip text={t("E36Wd4")}><Button variant="icon-only" icon={RotateIcon} aria-label={t("LzFiKG")} disabled={disabled}
        onClick={() => change({ ...value, x: 100 - value.y, y: value.x, rotation: (value.rotation + 90) % 360 })} /></Tooltip>
    </div>
    <Slider className="imageCropPosition" aria-label={t("IBQxkI")}
      aria-valuetext={t("8drK3z", { leftValue: share(area.left, width), rightValue: share(width - area.width - area.left, width) })} disabled={disabled || width <= area.width}
      value={value.x} onChange={(x) => change({ ...value, x })} />
    <Slider className="imageCropPosition" aria-label={t("SXIgR9")}
      aria-valuetext={t("Mrgs5G", { topValue: share(area.top, height), bottomValue: share(height - area.height - area.top, height) })} disabled={disabled || height <= area.height}
      value={value.y} onChange={(y) => change({ ...value, y })} />
  </>;
}

interface Props {
  file: File;
  source: string;
  kind: CropKind;
  allowAnimation?: boolean;
  animatedNotice?: ReactNode;
  close(): void;
  apply(data: string, edited: boolean): void;
}

const position = (px: number, range: number) => range > 0 ? Math.max(0, Math.min(100, px * 100 / range)) : 50;

interface StageProps {
  file: File;
  source: string;
  kind: CropKind;
  image: React.RefObject<HTMLImageElement | null>;
  freeze: boolean;
  disabled: boolean;
  transform: typeof center;
  change: React.Dispatch<React.SetStateAction<typeof center>>;
  area: CropArea;
  width: number;
  height: number;
  loaded(dimensions: { w: number; h: number }): void;
  failed(message: string): void;
}

function CropStage({ file, source, kind, image, freeze, disabled, transform, change, area, width, height, loaded, failed }: StageProps) {
  const preview = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const hint = useId();
  const drag = useRef<{ x: number; y: number; left: number; top: number }>(null);
  const rotated = transform.rotation % 180 !== 0;
  const w = rotated ? height : width, h = rotated ? width : height;
  const ratio = ratios[kind];
  const movable = area.width < width || area.height < height;
  useLayoutEffect(() => {
    const canvas = preview.current;
    if (!canvas || !image.current?.naturalWidth) return;
    const scale = Math.min(1, 1200 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext("2d")?.drawImage(image.current, 0, 0, canvas.width, canvas.height);
  }, [disabled, freeze, h, image, w]);
  useLayoutEffect(() => {
    const target = frame.current;
    if (!target || disabled) return;
    function zoom(event: WheelEvent) {
      event.preventDefault();
      change((old) => ({ ...old, zoom: Math.min(2, Math.max(1, old.zoom - Math.sign(event.deltaY) * 0.025)) }));
    }
    target.addEventListener("wheel", zoom, { passive: false });
    return () => target.removeEventListener("wheel", zoom);
  }, [change, disabled]);

  function move(left: number, top: number, dx: number, dy: number) {
    if (!frame.current?.clientWidth) return;
    const scale = area.width / frame.current.clientWidth;
    change({ ...transform, x: position(left - dx * scale, width - area.width), y: position(top - dy * scale, height - area.height) });
  }
  const style = {
    width: `${w / area.width * 100}%`, height: `${h / area.height * 100}%`, transform: `translate(-50%, -50%) rotate(${area.rotation}deg)`,
    left: `${(width / 2 - area.left) / area.width * 100}%`, top: `${(height / 2 - area.top) / area.height * 100}%`,
  };
  return <>
    <div className="imageCropStage" role="group" aria-label={t("40CNiu", { filename: file.name })} aria-describedby={hint}
      tabIndex={disabled ? -1 : 0} onKeyDown={(event) => {
        if (disabled || !movable || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const step = event.shiftKey ? 40 : 4;
        move(area.left, area.top, event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0,
          event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0);
      }} onPointerDown={(event) => {
        if (disabled || event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, y: event.clientY, left: area.left, top: area.top };
      }} onLostPointerCapture={() => { drag.current = null; }} onPointerMove={(event) => {
        const start = drag.current;
        if (!disabled && event.isPrimary && start) move(start.left, start.top, event.clientX - start.x, event.clientY - start.y);
      }}>
      <div className="imageCropFrame" data-kind={kind} ref={frame} style={{ aspectRatio: ratio, width: `min(100% - 16px, ${ratio * 96}cqh)` }}>
        <img ref={image} alt={t("SJNNgO")} hidden={freeze} draggable={false} src={source} onError={() => failed(t("+ITMYX"))}
          onLoad={({ currentTarget }) => loaded({ w: currentTarget.naturalWidth, h: currentTarget.naturalHeight })} style={style} />
        {freeze && <canvas ref={preview} style={style} />}
      </div>
    </div>
    <div id={hint} className="imageCropHint">{movable ? tx("YIfE3a", {
      arrowKeys: "Arrow keys", shiftKey: t("q+/2+S"), arrowKeysHook: (text) => <kbd>{text}</kbd>, shiftKeyHook: (text) => <kbd>{text}</kbd>,
    }) : t("jUze6F")}</div>
  </>;
}

export function ImageCrop({ file, source, kind, close, apply, allowAnimation = true, animatedNotice }: Props) {
  const image = useRef<HTMLImageElement>(null);
  const worker = useRef<Worker | null>(null);
  const [dimensions, setDimensions] = useState<{ w: number; h: number }>();
  const [transform, change] = useState(center);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState("");
  const reduced = useReducedMotion();
  const animated = animatedImage(source);
  const freeze = animated && (!allowAnimation || reduced);
  const ratio = ratios[kind];
  const { w, h } = dimensions ?? { w: 1, h: 1 };
  const rotated = transform.rotation % 180 !== 0;
  const width = rotated ? h : w;
  const height = rotated ? w : h;
  const area = cropArea(width, height, transform, ratio);
  const edited = transform.zoom !== 1 || transform.rotation !== 0 || area.left !== (width - area.width) / 2 || area.top !== (height - area.height) / 2;
  const disabled = !dimensions || busy || closing;
  const tooLarge = t(kind === "background" ? "mrlScX" : "KNp9Md");

  function cancel() {
    worker.current?.terminate();
    worker.current = null;
  }
  useLayoutEffect(() => cancel, []);

  function failed(message: string) {
    cancel();
    setBusy(false);
    setError(message);
  }
  function save() {
    if (!image.current || disabled || worker.current) return;
    function done(data: string) {
      const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
      if ((data.length - data.indexOf(",") - 1) * 3 / 4 - padding > 10_485_760) return failed(tooLarge);
      apply(data, edited);
    }
    try {
      const raster = rasterArea(area, width, height);
      if (!animated || !allowAnimation) return done(cropStill(image.current, raster, kind));
      const size = outputSize(raster, kind);
      if (!transform.rotation && size.width === w && size.height === h) return done(source);
      setError("");
      setBusy(true);
      const task = new Worker(new URL("./animation.worker.ts", import.meta.url), { type: "module" });
      worker.current = task;
      task.onmessage = ({ data }) => {
        if (worker.current !== task) return;
        if (typeof data.result !== "string") return failed(data.tooLarge ? tooLarge : t("EaD/yr"));
        cancel();
        if (data.compressed) showToast(t("AXCEeG", { maxSize: "10 MB" }));
        done(data.result);
      };
      task.onerror = () => failed(t("EaD/yr"));
      task.postMessage({ file, area: raster, kind, webp: source.startsWith("data:image/webp;") });
    } catch { failed(t("EaD/yr")); }
  }

  return <Modal title={t("DxAYCF")} size="medium" onClosing={() => { cancel(); setClosing(true); }} onClose={close} footer={<>
    <Button variant="link" onClick={() => change(center)} disabled={disabled || !edited}>{t("yBZMsQ")}</Button>
    <Button variant="secondary" onClick={close}>{t("9TG40l")}</Button>
    <Button submitting={busy} disabled={disabled} onClick={save}>{t("ZSHmKD")}</Button>
  </>}>
    {animated && animatedNotice}
    <CropStage file={file} source={source} kind={kind} image={image} freeze={freeze} disabled={disabled}
      transform={transform} change={change} area={area} width={width} height={height} loaded={setDimensions} failed={failed} />
    <CropControls disabled={disabled} width={width} height={height} area={area} value={transform} change={change} />
    <span className="imageCropAnnouncement" role="status">{t("uYhsHT", { degrees: transform.rotation })}</span>
    {error && <Text color="text-feedback-critical" role="alert">{error}</Text>}
  </Modal>;
}
