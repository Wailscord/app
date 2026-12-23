import { useEffect, useState } from "react";
import { useContextMenuOpen } from "@/components/common/menu/host";
import { useContributions } from "@/extensions/registry";
import { useSettingsModal } from "@/views/settings/store";
import { useModalOpen } from "@/components/common/Modal";

export function useDiscoveryVisibility(visible = true): boolean {
  const modal = useModalOpen();
  const hostedModal = useContributions((state) => state.modals.length > 0);
  const settings = useSettingsModal((state) => state.open);
  const menu = useContextMenuOpen();
  const [fullscreen, setFullscreen] = useState(() => globalThis.document?.fullscreenElement != null);
  useEffect(() => {
    const change = () => setFullscreen(document.fullscreenElement != null);
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);
  return visible && !modal && !hostedModal && !settings && !menu && !fullscreen;
}
