import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { navigateToGuild } from "@/router";
import { joinPreviewedGuild, previewDiscoveredGuild } from "@/stores/actions/lurking";
import { DiscordAPIError } from "@/stores/actions/messages";
import { isJoinedGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { showJoinFailure } from "./joinFailure";

function openServer(id: string, load: () => Promise<void>) {
  if (isJoinedGuild(id)) return navigateToGuild(id);
  const { generation, pending } = useLurkingStore.getState();
  if (pending.has(id)) return;
  void load().catch((error: unknown) => {
    if (generation !== useLurkingStore.getState().generation || error instanceof DOMException && error.name === "AbortError") return;
    if (showJoinFailure(error)) return;
    const code = error instanceof DiscordAPIError ? error.code : undefined;
    showToast(t(code === 40069 ? "2LLbj9" : code === 40007 ? "GzD/aa" : "+XstB0"), { kind: "error" });
  });
}

export function visitDiscoveredServer(id: string, recommendationId?: string) {
  openServer(id, () => previewDiscoveredGuild(id, recommendationId));
}

export function joinDiscoveredServer(id: string) {
  openServer(id, async () => {
    await previewDiscoveredGuild(id);
    await joinPreviewedGuild(id);
  });
}
