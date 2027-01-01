import { useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { cx } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Collectibles, Member, User } from "@/discord/types";
import { Part } from "@/extensions/Part";
import { t } from "@/i18n";
import { CheckmarkSmallBoldIcon } from "@/icons";
import { itemImage, Kind } from "@/stores/actions/shop";
import { visibleServerTag } from "@/stores/primaryGuild";
import { snowflake } from "@/utils/snowflake";
import { StyledName } from "@/views/profile/StyledName";
import { useLocalPrefs } from "@/views/settings/prefs";
import { TagLabel } from "./ServerTag";
import "./dmIdentity.css";

export function DMIdentity({ user, name, muted, active, official, animate = false }: {
  user?: User; name: string; muted: boolean; active: boolean; official: boolean; animate?: boolean;
}) {
  const tag = user && !official ? visibleServerTag(user) : undefined;
  return <div className="dmtext_nameAndDecorators">
    <StyledName className="dmtext_name" name={name} styles={user?.display_name_styles} effects={active} animated={animate} />
    {tag && <span className={cx("dm_clanTag", muted && "dm_clanTagMuted")}><TagLabel tag={tag} /></span>}
    {official && <span className="dm_officialTag botTag px botTagRegular" role="img" aria-label={t("7s687k")} title={t("7s687k")}>
      <CheckmarkSmallBoldIcon className="botTagVerified" size="xs" color="currentColor" />
      <span className="botText">{t("lKQ7Wt")}</span>
    </span>}
  </div>;
}

const palettes: Record<string, [string, string]> = {
  crimson: ["#900007", "#e7040f"], berry: ["#893a99", "#b11fcf"], sky: ["#0080b7", "#56ccff"],
  teal: ["#086460", "#7deed7"], forest: ["#2d5401", "#6aa624"], bubble_gum: ["#dc3e97", "#f957b3"],
  violet: ["#730bc8", "#972fed"], cobalt: ["#0131c2", "#4278ff"], clover: ["#047b20", "#63cd5a"],
  lemon: ["#f6cd12", "#fed400"], white: ["#fff", "#fff"], black: ["#000", "#000"],
};

export function plateStyle(plate: Plate, theme: string): CSSProperties {
  const light = theme === "light", neutral = light ? "255 255 255" : "0 0 0";
  const colors = Object.hasOwn(palettes, plate.palette) ? palettes[plate.palette] : undefined;
  return {
    "--custom-nameplate": colors ? `color-mix(in srgb, ${colors[light ? 1 : 0]} 20%, transparent)` : "transparent",
    "--custom-nameplate-neutral": `rgb(${neutral} / .22)`, "--custom-nameplate-neutral-hovered": `rgb(${neutral} / .33)`,
  } as CSSProperties;
}

export function watchFocus(change: () => void) {
  window.addEventListener("focus", change);
  window.addEventListener("blur", change);
  return () => {
    window.removeEventListener("focus", change);
    window.removeEventListener("blur", change);
  };
}

type Plate = NonNullable<Collectibles["nameplate"]>;
type Placement = "channel" | "member" | "account";

function usePlateVisible(plate: Plate | null | undefined): boolean {
  const highContrast = useLocalPrefs((s) => s.highContrastMode);
  const expires = plate?.expires_at ?? Infinity;
  const deadline = expires < 1e12 ? expires * 1000 : expires;
  const visible = !highContrast && !!plate && snowflake(plate.sku_id) && deadline > Date.now();
  useDeadline(visible ? deadline : Infinity);
  return visible;
}

export const useDMNameplateEligible = (user: User | undefined, active: boolean): boolean => usePlateVisible(active ? user?.collectibles?.nameplate : undefined);

export function useNameplate(user?: User, member?: Member): Plate | undefined {
  const plate = member?.collectibles?.nameplate ?? user?.collectibles?.nameplate;
  return usePlateVisible(plate) ? plate ?? undefined : undefined;
}

export function usePlateMotion(active: boolean) {
  const focused = useSyncExternalStore(watchFocus, () => document.hasFocus(), () => false);
  return !useReducedMotion() && focused && active;
}

function NameplateArt({ plate, animate, placement = "channel" }: { plate: Plate; animate: boolean; placement?: Placement }) {
  const [failed, setFailed] = useState<"animated" | "static">();
  const ref = useRef<HTMLDivElement>(null);
  const animated = animate && !failed;
  const src = failed !== "static" ? itemImage({ type: Kind.nameplate, sku_id: plate.sku_id }, animated) : undefined;
  useLayoutEffect(() => {
    const art = ref.current;
    const content = placement === "account" ? undefined : art?.parentElement?.querySelector(placement === "member" ? ".ml-layout" : ".dmtext_layout");
    if (!art || !content) return;
    const observer = new ResizeObserver(([entry]) => {
      art.style.setProperty("--dm-art-start", `${entry.contentRect.width + (placement === "member" ? 10 : -5)}px`);
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [failed === "static", placement]);
  if (!src) return null;
  const colors = Object.hasOwn(palettes, plate.palette) ? palettes[plate.palette] : undefined;
  const style = colors && { "--dm-art-dark": colors[0], "--dm-art-light": colors[1] } as CSSProperties;
  return <div ref={ref} className="dm_nameplateArt" data-place={placement} aria-hidden="true" style={style} data-animate={animate || undefined}>
    <img key={src} alt="" src={src} onError={() => setFailed(animated ? "animated" : "static")} />
  </div>;
}

export function Nameplate({ plate, animate = false, placement }: { plate?: Plate; animate?: boolean; placement: Placement }) {
  return plate && <Part name="user.nameplate"><NameplateArt key={plate.sku_id} plate={plate} animate={animate} placement={placement} /></Part>;
}

export function DMNameplate({ user, active, animate = false }: { user?: User; active: boolean; animate?: boolean }) {
  const plate = user?.collectibles?.nameplate;
  if (!active || !plate) return null;
  return <Part name="user.nameplate"><NameplateArt key={plate.sku_id} plate={plate} animate={animate} /></Part>;
}
