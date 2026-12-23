import { usePart } from "@/extensions/Part";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useDeadline } from "@/components/common/useDeadline";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { UserProfile } from "@/stores/actions/misc";
import { Kind, type ShopItem } from "@/stores/actions/shop";
import { gifAutoPlay, useUserSetting } from "@/stores/userSettings";
import { profileItem } from "./look";
import { ProfileEffect } from "./ProfileEffect";
import { ProfileFrame } from "./ProfileFrame";
import { frameInsets } from "./profileFrameLayout";
import { useProfileItem } from "./profileItems";

type Surface = "popout" | "sidebar" | "modal" | "embed" | "preview";

function Effect({ item, surface }: { item: ShopItem; surface: Surface }) {
  const marker = useRef<HTMLDivElement>(null);
  const [hovering, setHovering] = useState(false);
  const autoPlay = useUserSetting(gifAutoPlay) || surface !== "embed";
  const reduced = useReducedMotion();
  useEffect(() => {
    const host = marker.current?.parentElement;
    if (!host || surface === "preview") return;
    const enter = () => setHovering(true), leave = () => setHovering(false);
    setHovering(host.matches(":hover"));
    host.addEventListener("mouseenter", enter);
    host.addEventListener("mouseleave", leave);
    return () => {
      host.removeEventListener("mouseenter", enter);
      host.removeEventListener("mouseleave", leave);
    };
  }, [surface]);
  return <div ref={marker} className="up-effectHost">
    <ProfileEffect item={item} hovering={hovering} autoPlay={autoPlay} dimOnHover={autoPlay || reduced} />
  </div>;
}

export function useProfileLayers(profile: UserProfile | undefined, surface: Surface, style?: CSSProperties, current?: () => boolean,
  preview?: Partial<Record<1 | 3, ShopItem | null>>) {
  const now = Date.now();
  function slot(kind: 1 | 3) {
    const item = preview?.[kind];
    if (item || item === null && !profile?.guild_member_profile) return;
    return profileItem(profile, kind, now, item === null ? "main" : undefined);
  }
  const showEffect = usePart("user.profileEffect"), showFrame = usePart("user.profileFrame");
  const effectSlot = showEffect ? slot(Kind.effect) : undefined, frameSlot = showFrame ? slot(Kind.frame) : undefined;
  useDeadline(Math.min(effectSlot?.expires ?? Infinity, frameSlot?.expires ?? Infinity));
  const loadedEffect = useProfileItem(effectSlot, current), loadedFrame = useProfileItem(frameSlot, current);
  const effect = preview?.[Kind.effect] ?? loadedEffect, frame = preview?.[Kind.frame] ?? loadedFrame;
  const width = surface === "sidebar" ? 304 : surface === "modal" ? 400 : style ? 304 : 300;
  const inset = frame && frameInsets(frame, width);
  if (inset) style = { ...style, "--up-frame-top": `${inset.top}px`, "--up-frame-bottom": `${inset.bottom}px`,
    "--up-frame-side": `${inset.side}px` } as CSSProperties;
  return { style, layers: (effect || frame) && <>
    {effect && <Effect key={`effect:${effect.sku_id}`} item={effect} surface={surface} />}
    {frame && <ProfileFrame key={`frame:${frame.sku_id}`} item={frame} modal={surface === "modal"}
      fadeIn={surface !== "sidebar" && surface !== "embed"} />}
  </> };
}
