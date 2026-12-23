import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { cx } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import type { Collectibles, User } from "@/discord/types";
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

export function watchFocus(change: () => void) {
  window.addEventListener("focus", change);
  window.addEventListener("blur", change);
  return () => {
    window.removeEventListener("focus", change);
    window.removeEventListener("blur", change);
  };
}

export function useDMNameplateEligible(user: User | undefined, active: boolean): boolean {
  const plate = active ? user?.collectibles?.nameplate : undefined;
  const highContrast = useLocalPrefs((s) => s.highContrastMode);
  const expires = plate?.expires_at ?? Infinity;
  const deadline = expires < 1e12 ? expires * 1000 : expires;
  const visible = !highContrast && !!plate && snowflake(plate.sku_id) && deadline > Date.now();
  useDeadline(visible ? deadline : Infinity);
  return visible;
}

function NameplateArt({ plate, animate }: { plate: NonNullable<Collectibles["nameplate"]>; animate: boolean }) {
  const [failed, setFailed] = useState<"animated" | "static">();
  const ref = useRef<HTMLDivElement>(null);
  const animated = animate && !failed;
  const src = failed !== "static" ? itemImage({ type: Kind.nameplate, sku_id: plate.sku_id }, animated) : undefined;
  useLayoutEffect(() => {
    const art = ref.current;
    const content = art?.parentElement?.querySelector(".dmtext_layout");
    if (!art || !content) return;
    const observer = new ResizeObserver(([entry]) => {
      art.style.setProperty("--dm-art-start", `${entry.contentRect.width - 5}px`);
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [failed === "static"]);
  if (!src) return null;
  const colors = Object.hasOwn(palettes, plate.palette) ? palettes[plate.palette] : undefined;
  const style = colors && { "--dm-art-dark": colors[0], "--dm-art-light": colors[1] } as CSSProperties;
  return <div ref={ref} className="dm_nameplateArt" aria-hidden="true" style={style} data-animate={animate || undefined}>
    <img key={src} alt="" src={src} onError={() => setFailed(animated ? "animated" : "static")} />
  </div>;
}

export function DMNameplate({ user, active, animate = false }: { user?: User; active: boolean; animate?: boolean }) {
  const plate = user?.collectibles?.nameplate;
  if (!active || !plate) return null;
  return <Part name="user.nameplate"><NameplateArt key={plate.sku_id} plate={plate} animate={animate} /></Part>;
}
