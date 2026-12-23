import { lazy, Suspense } from "react";
import { useContributions } from "@/extensions/registry";
import { onRouteChange } from "@/router";
import { useExperimentStore } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { useSettingsModal } from "@/views/settings/store";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { storeGiftPanel } from "./target";

const NitroGift = lazy(() => import("./NitroGift"));
let active: (() => void) | undefined;

export function openGiftSelection(): void {
  if (active) return;
  const panel = storeGiftPanel(() => active === close);
  if (!panel) return;
  const close = openModal((dismiss) => <Suspense fallback={null}><NitroGift panel={panel} onClose={dismiss} /></Suspense>);
  active = close;
  const changed = () => {
    try { panel.assertCurrent(); }
    catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
      close();
    }
  };
  const subscriptions = [onRouteChange(close), useUserStore.subscribe(changed), useLurkingStore.subscribe(changed),
    useExperimentStore.subscribe(changed), useStreamerMode.subscribe(changed), useSettingsModal.subscribe(changed),
    useContributions.subscribe(({ modals }) => {
      if (modals.some((entry) => entry.close === close)) return;
      active = undefined;
      for (const unsubscribe of subscriptions) unsubscribe();
    })];
}
