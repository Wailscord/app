import { getCurrentUser } from "@/stores";
import { sendThemeMessage } from "@/stores/actions/messages";
import { readColors, type ClientTheme } from "@/utils/clientTheme";
import { planCardShare } from "@/views/chat/message/cardDelivery";
import type { Destination } from "@/views/chat/message/forwarding";

export function planThemeShare(theme: ClientTheme, rows: Destination[], comment: string, cancelled: () => boolean) {
  if (!readColors(theme)) return;
  const share = { colors: theme.colors.map((hex) => hex.slice(1)), gradient_angle: theme.gradientAngle,
    base_mix: theme.baseMix, base_theme: theme.theme === "light" ? 2 : 0 };
  return planCardShare(rows, comment, () => !cancelled() && getCurrentUser()?.premium_type === 2,
    (target, content, nonce) => sendThemeMessage(target.id, content, nonce, share));
}
