import { closeTopLayer } from "@/components/common/layer/Layer";
import { isPhone } from "@/platform/phone";
import { canGoBack, goInHistory } from "@/router";
import { showPane, usePanes } from "@/router/panes";

export function goBack(): boolean {
  if (closeTopLayer()) return true;
  if (isPhone()) {
    if (usePanes.getState().pane === "list") return false;
    showPane("list");
    return true;
  }
  if (!canGoBack()) return false;
  goInHistory(-1);
  return true;
}
