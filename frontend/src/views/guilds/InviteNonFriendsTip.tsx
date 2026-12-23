import type { RefObject } from "react";
import { Button, DiscoveryCoachmark } from "@/components/common";
import { t } from "@/i18n";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";

const content = DiscoveryContent.INVITE_NONFRIENDS_TO_GDM_COACHMARK;

export function InviteNonFriendsTip({ target }: { target: RefObject<HTMLElement | null> }) {
  const shown = useDiscoveryContent(content);
  const dismiss = () => void dismissDiscoveryContent(content);
  return <DiscoveryCoachmark target={target} shown={shown} title={t("Ur/4dI")} body={t("AVPtNF")} onClose={dismiss}
    actions={<Button size="small" onClick={dismiss}>{t("NX+WJN")}</Button>} />;
}
