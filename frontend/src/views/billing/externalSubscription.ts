import { t, tx } from "@/i18n";
import { openAlert } from "@/views/menus/alert";
import { gatewayLinks, gatewayName } from "@/views/nitroSubscription/model";

const appleAdvancedCommerce = 9;

export function showExternalNitro(gateway: number) {
  const paymentGatewayName = gatewayName(gateway);
  openAlert({ title: t("6mIX6s", { paymentGatewayName }), body: tx("EOa8ei", { paymentGatewayName, subscriptionManagementLink: gatewayLinks(gateway).manage }) });
}
export function showExternalBoosts(gateway: number) {
  const paymentGatewayName = gatewayName(gateway);
  openAlert({ title: t("rTk9v/", { paymentGatewayName }), body: gateway === appleAdvancedCommerce ? t("nv1IqK") :
    tx("NY03WF", { paymentGatewayName, subscriptionManagementLink: gatewayLinks(gateway).manage }) });
}
