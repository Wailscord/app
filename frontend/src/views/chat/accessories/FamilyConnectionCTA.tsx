import type { Message } from "@/discord/types";
import { Button } from "@/components/common";
import { t } from "@/i18n";
import { resumeFamilyConnection } from "@/views/familyCenter/FamilyPendingConnectionDialog";
import { getPendingFamilyConnection, usePendingFamilyConnection } from "@/stores/familyPendingConnection";
import { useMessage } from "@/stores/message";
import { openSettings } from "@/views/settings/store";
import { ageVerificationNotification } from "./ageVerificationNotification";
import { useOfficialNotice } from "./useOfficialNotice";

function hasConnectionCTA(message: Message | undefined) {
  const ctas = ageVerificationNotification(message)?.ctas;
  return ctas?.includes("connect_to_teen") === true && !ctas.includes("retry");
}

export function FamilyConnectionCTA({ channelId, messageId }: { channelId: string; messageId: string }) {
  const message = useMessage(channelId, messageId);
  const pending = usePendingFamilyConnection();
  const source = useOfficialNotice(message);
  if (!source || !pending || !hasConnectionCTA(message)) return null;
  return <div className="familyConnectionCTA"><Button onClick={() => {
    const live = getPendingFamilyConnection();
    if (!source.current() || !hasConnectionCTA(message) || (live && live !== pending)) return;
    if (!resumeFamilyConnection()) openSettings("family-center");
  }}>{t("n8a49k")}</Button></div>;
}
