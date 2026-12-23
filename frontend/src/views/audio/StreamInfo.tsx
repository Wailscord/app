import { useEffect, useState, type RefObject } from "react";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { useStreamInfo } from "./streamInfoSettings";
import { measureVideo } from "./videoStats";
import "./streamInfo.css";

type Surface = RefObject<HTMLVideoElement | HTMLCanvasElement | null>;
type Sample = ReturnType<ReturnType<typeof measureVideo>["sample"]>;

export function StreamInfo({ surface }: { surface: Surface }) {
  const developer = useUserSetting(isDeveloperMode);
  const enabled = useStreamInfo(s => s.enabled);
  return enabled && developer ? <HoveredInfo surface={surface} /> : null;
}

function HoveredInfo({ surface }: { surface: Surface }) {
  const [hovered, setHovered] = useState<HTMLVideoElement | HTMLCanvasElement>();
  const [sample, setSample] = useState<Sample>();
  useEffect(() => {
    const node = surface.current, tile = node?.parentElement;
    if (!node || !tile) return;
    const enter = () => setHovered(node), leave = () => setHovered(undefined);
    tile.addEventListener("mouseenter", enter);
    tile.addEventListener("mouseleave", leave);
    if (tile.matches(":hover")) enter();
    return () => {
      tile.removeEventListener("mouseenter", enter);
      tile.removeEventListener("mouseleave", leave);
    };
  }, [surface]);
  useEffect(() => {
    if (!hovered) return;
    const source = "srcObject" in hovered ? hovered.srcObject : hovered;
    if (!source) return;
    const meter = measureVideo(source);
    const timer = setInterval(() => setSample(meter.sample()), 1000);
    return () => {
      clearInterval(timer);
      meter.stop();
      setSample(undefined);
    };
  }, [hovered]);
  if (!hovered) return null;
  const outbound = "srcObject" in hovered;
  const size = sample ?? (!outbound ? hovered : undefined);
  return <span className="streamInfo" dir="ltr">
    <strong>Stream Info</strong>
    <span>Video Codec: <strong>{size ? "VP9" : "-"}</strong></span>
    <span>Resolution: <strong>{size ? `${size.width} x ${size.height}` : "-"}</strong></span>
    <span>FPS: <strong>{sample?.fps ?? "-"}</strong></span>
    {outbound && <span>Encoded Bitrate: <strong>{sample ? `${sample.kbps.toFixed(2)} Kbps` : "unknown"}</strong></span>}
  </span>;
}
