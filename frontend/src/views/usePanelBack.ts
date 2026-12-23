import { useEscapeLayer } from "@/components/common";
import { usePhone } from "@/platform/phone";
import { useUIState } from "./uiState";

export function usePanelBack(channelId: string, open: boolean) {
  useEscapeLayer(() => useUIState.getState().setSidePanel(channelId, undefined), usePhone() && open);
}
