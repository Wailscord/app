import { Browser } from "@wailsio/runtime";
import { showToast } from "@/extensions/registry";
import { DiscordService } from "@/platform/native";
import { silenceRing, type IncomingRing } from "@/stores/voiceState";
import { ringingChannel } from "./privateTarget";

export function handleRingAction(ring: IncomingRing, action: "decline" | "browser") {
  void respondToRing(ring, action).catch((error: unknown) => {
    showToast(error instanceof Error ? error.message : String(error), { kind: "error" });
  });
}

export async function respondToRing(ring: IncomingRing, action: "decline" | "browser") {
  const target = ringingChannel(ring);
  if (!target) return;
  const restore = silenceRing(ring);
  if (!restore) return;
  try {
    if (action === "decline") {
      await DiscordService.stopRinging(ring.accountId, ring.channelId, ring.messageId);
    } else {
      await Browser.OpenURL(target.url);
    }
  } catch (error) {
    if (restore()) throw error;
  }
}
