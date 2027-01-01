import { useEffect, useLayoutEffect, useRef } from "react";
import { useModalOpen } from "@/components/common/Modal";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser } from "@/stores/user";
import { loadUserBadges, useUserBadges } from "@/views/profile/badges/catalog";
import { badgeId } from "@/views/profile/badges/directory";
import { openVoid } from "@/views/profile/void/open";
import { startVoidHum, type VoidHum } from "./voidHum";

const clicksNeeded = 5;
const art = { width: 3384, height: 1020, left: 2800, top: 74, spotWidth: 272, spotHeight: 310 };
const voidBanner = "/assets/content/8f774ab3b8482a9fd205e8b7285cc372448c4893d8fe9b50d37ddb70c922240d";

export const hasVoidBanner = (url: string | null | undefined) => !!url?.includes(voidBanner);

function placeSpot(layer: HTMLElement, spot: HTMLElement) {
  const { width, height } = layer.getBoundingClientRect(), scale = Math.max(width / art.width, height / art.height);
  spot.style.left = `${(width - art.width * scale) / 2 + art.left * scale}px`;
  spot.style.top = `${art.top * scale}px`;
  spot.style.width = `${art.spotWidth * scale}px`;
  spot.style.height = `${art.spotHeight * scale}px`;
}

export function VoidHotspot() {
  const userId = useCurrentUser()?.id, catalog = useUserBadges(userId);
  const enabled = useExperimentBucket("2026-10-orb-void") === 1, covered = useModalOpen();
  const layer = useRef<HTMLDivElement>(null), spot = useRef<HTMLButtonElement>(null);
  const clicks = useRef(0), hum = useRef<VoidHum>(undefined);
  const shown = enabled && !covered && !!catalog?.badges.some((badge) => badge.badge_id === badgeId.void && badge.owned != null);
  useEffect(() => { if (enabled && userId) void loadUserBadges(userId); }, [enabled, userId]);
  useEffect(() => () => {
    clicks.current = 0;
    hum.current?.stop();
    hum.current = undefined;
  }, [shown, userId]);
  useLayoutEffect(() => {
    const area = layer.current, button = spot.current;
    if (!area || !button) return;
    placeSpot(area, button);
    const observer = new ResizeObserver(() => placeSpot(area, button));
    observer.observe(area);
    return () => observer.disconnect();
  }, [shown]);
  if (!shown) return null;
  const press = () => {
    clicks.current += 1;
    if (clicks.current < clicksNeeded) {
      if (!hum.current?.extend()) hum.current = startVoidHum();
      return;
    }
    clicks.current = 0;
    hum.current?.stop();
    hum.current = undefined;
    openVoid();
  };
  return <div ref={layer} className="shopVoidLayer" aria-hidden>
    <button ref={spot} type="button" tabIndex={-1} aria-hidden onMouseDown={(event) => event.preventDefault()} onClick={press} />
  </div>;
}
