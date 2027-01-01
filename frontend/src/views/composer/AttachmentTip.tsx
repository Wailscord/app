import { useState, type RefObject } from "react";
import { Button, DiscoveryCoachmark, TextBadge } from "@/components/common";
import { t, tx } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useRoute } from "@/router";
import { codedLinkSession } from "@/stores/codedLinks";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { useDiscoveryVisibility } from "@/views/discovery";
import { openModal } from "@/views/menus/shared";
import { basicSKU } from "@/views/nitroOrbs/checkout";
import { NitroPurchase } from "@/views/nitroOrbs/Purchase";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

const schedule = DiscoveryContent.SCHEDULED_MESSAGES_DRAFT_COACHMARK;
const announcement = DiscoveryContent.ECLAIR_ANNOUNCEMENT;
const upsell = DiscoveryContent.ECLAIR_UPSELL;
const calendar = "https://cdn.discordapp.com/assets/content/c5582c3bbb97001b8a0f4686a09a93c734eef416f3d0e3c83eba4b6e8bbee2c2.svg";
const file = "https://cdn.discordapp.com/assets/content/804d87fc1c1330e6413159eaacc359de89bdfbec7b4602532b1bd074868783c8.svg";

export function useAttachmentTip(channelId: string, target: RefObject<HTMLElement | null>, canSchedule: boolean, canAttach: boolean, busy: boolean) {
  const user = useCurrentUser();
  const route = useRoute();
  const connected = useLurkingStore(state => state.connected);
  const hidden = useStreamerMode(hidePersonalInformation);
  const eclair = useExperimentBucket("2026-11-eclair") === 1;
  const session = codedLinkSession();
  const [dismissed, setDismissed] = useState<{ channelId: string; session: AbortSignal }>();
  const quiet = useDiscoveryVisibility(connected && !hidden && !busy && route.name === "channel" && (route.threadId ?? route.channelId) === channelId);
  const seen = useDiscoveryContentDismissed(schedule);
  const scheduled = canSchedule && !seen;
  const subscriber = user?.premium_type === 3;
  const id = scheduled ? schedule : subscriber ? announcement : upsell;
  const available = scheduled || (canAttach && eclair && !!user && user.premium_type !== 2 &&
    (dismissed?.channelId !== channelId || dismissed.session !== session));
  const visible = useDiscoveryContent(id, quiet && available);
  function dismiss() {
    if (!visible || session.aborted || getCurrentUser()?.id !== user?.id) return;
    if (scheduled) setDismissed({ channelId, session });
    void dismissDiscoveryContent(id).catch(() => undefined);
  }
  if (!visible) return { dismiss, view: null };
  function subscribe() {
    if (session.aborted || !user || getCurrentUser()?.id !== user.id || getCurrentUser()?.premium_type !== user.premium_type ||
      hidePersonalInformation(useStreamerMode.getState())) return;
    void dismissDiscoveryContent(announcement).catch(() => undefined);
    dismiss();
    openModal(close => <NitroPurchase sku={basicSKU} onClose={close} />);
  }
  const maxSize = t("pIn7Af", { size: 100 });
  const confirm = <Button onClick={dismiss}>{t("NX+WJN")}</Button>;
  const view = scheduled ? <DiscoveryCoachmark shown target={target} position="top" gradient="purple" dismissOnScroll
    title={t("ZT58S4")} body={tx("A2yQnt")} onClose={dismiss} actions={confirm} graphic={<img src={proxied(calendar)} alt="" />} /> :
    <DiscoveryCoachmark shown target={target} position="top" onClose={dismiss} graphic={<img className="basicUploadArt" src={proxied(file)} alt="" />}
      title={<><TextBadge>{t("oW0eUd")}</TextBadge> {subscriber ? t("BZm6pe", { maxSize }) : t("p7a7oc")}</>}
      body={t(subscriber ? "IEqWmf" : "Z8GK4c", { maxSize })}
      actions={subscriber ? confirm : <Button variant="expressive" icon={NitroWheelIcon} onClick={subscribe}>{t("9CM5v9")}</Button>} />;
  return { dismiss, view };
}
