import { Badge } from "@/components/common";
import { t } from "@/i18n";
import { WarningIcon } from "@/icons";
import { familyWarningDays, incomingFamilyRequests, useFamilyCenter } from "@/stores/familyCenter";
import { useCurrentUser } from "@/stores/user";
import { LinkStatus } from "@/views/familyCenter/types";
import { useSettingsNavigation } from "./navigation";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { Category, NavigatorSetting } from "./ui";

export function FamilyCenterBadge() {
  const hidden = useStreamerMode(hidePersonalInformation);
  const incoming = useFamilyCenter(incomingFamilyRequests);
  const warning = useFamilyCenter(familyWarningDays) != null;
  if (hidden) return null;
  if (warning) return <WarningIcon size="sm" color="var(--icon-feedback-warning)" />;
  return incoming > 0 && <Badge count={incoming} />;
}

export function FamilyCenterSummary() {
  const { navigate } = useSettingsNavigation();
  const hidden = useStreamerMode(hidePersonalInformation);
  const teen = useCurrentUser()?.nsfw_allowed === false;
  const connected = useFamilyCenter((state) => state.links.some((link) => link.link_status === LinkStatus.Active));
  const warning = useFamilyCenter(familyWarningDays) != null;
  return <Category id="family-center" title={t("RZqaJn")} badge={<FamilyCenterBadge />}>
    <NavigatorSetting title={hidden ? t("RZqaJn") : t(connected ? "IcMQUP" : "n8wrn/")}
      subtitle={hidden ? undefined : t(teen ? connected ? "G8lHFU" : "uOLNEZ" : "Z53oSM")}
      icon={!hidden && warning ? WarningIcon : undefined} iconColor="var(--icon-feedback-warning)" iconBackground="var(--background-feedback-mod-warning)" onClick={() => navigate("account", null, "family-center")} />
  </Category>;
}
