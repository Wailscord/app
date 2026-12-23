import { useLayoutEffect } from "react";
import { create } from "zustand";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { AppService } from "@/platform/native";
import { DiscoveryContent, dismissDiscoveryContent } from "@/stores/discovery";
import { useExperimentStore } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { checkpointSession } from "./access";

export const useCheckpointBusy = create(() => false);
let active = false;

export function dismissIntro() {
  void dismissDiscoveryContent(DiscoveryContent.BUILD_A_BEAR_INTRO).catch(() => showToast(t("fEptJP"), { kind: "error" }));
}

export async function launchCheckpoint(rail = false) {
  if (active) return;
  const lease = checkpointSession(rail);
  if (!lease) return;
  const session = lease;
  active = true;
  useCheckpointBusy.setState(true);
  let remove: (() => void) | undefined;
  function close() {
    if (session.signal.aborted) return;
    session.revoke();
    for (const unsubscribe of subscriptions) unsubscribe();
    active = false;
    useCheckpointBusy.setState(false);
    remove?.();
  }
  function changed() { if (!session.current()) close(); }
  const subscriptions = [useUserStore.subscribe(changed), useLurkingStore.subscribe(changed),
    useStreamerMode.subscribe(changed), useExperimentStore.subscribe(changed)];
  try {
    const [response, { parseRecap }, { Viewer }] = await Promise.all([
      AppService.readCheckpoint(session.account, session.sessionId, session.signal), import("./recap"), import("./Viewer"),
    ]);
    if (!session.current()) return close();
    const data = parseRecap(response);
    let mounted = false;
    function Host() {
      useLayoutEffect(() => {
        mounted = true;
        return () => { mounted = false; queueMicrotask(() => { if (!mounted) close(); }); };
      }, []);
      return session.current() ? <Viewer data={data} session={session} close={close} /> : null;
    }
    remove = openModal(() => <Host />);
    useCheckpointBusy.setState(false);
    dismissIntro();
  } catch {
    if (session.current()) showToast(t("fEptJP"), { kind: "error" });
    close();
  }
}
