import { useEffect, type RefObject } from "react";
import { DiscoveryCoachmark, NewBadge } from "@/components/common";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { getCurrentUserId, useUserStore } from "@/stores/user";

const graphic = "https://cdn.discordapp.com/assets/content/1aee18a88708f7137538bf638673c1d81a88b4c811bbf4c9c061e0882c3c2d22.svg";

export function DrawingEducation({ target, show, host = false }: { target: RefObject<HTMLElement | null>; show: boolean; host?: boolean }) {
  const account = useUserStore(s => s.currentUserId);
  const id = host ? DiscoveryContent.STREAM_DRAWING_STREAMER_EDUCATION_POPOVER : DiscoveryContent.STREAM_DRAWING_VIEWER_EDUCATION_POPOVER;
  const shown = useDiscoveryContent(id, show);
  function dismiss() {
    if (account && getCurrentUserId() === account) void dismissDiscoveryContent(id).catch(() => undefined);
  }
  useEffect(() => {
    const node = target.current;
    if (!shown || !node) return;
    node.addEventListener("click", dismiss, true);
    return () => node.removeEventListener("click", dismiss, true);
  }, [target, shown, id, account]);
  return shown && <DiscoveryCoachmark shown target={target} position="top" align="center"
    badge={<NewBadge />} title={t("SdXXOA")} body={t(host ? "oX0kVA" : "RIanNU")} graphic={<img src={proxied(graphic)} alt="" />}
    actions={null} onClose={dismiss} />;
}
