import { getUserExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

export const recapExperiment = "2026-09-build-a-bear";
export const introExperiment = "2026-11-checkpoint-intro";
export const imageExperiment = "2026-11-build-a-bear-images";
const feature = murmurhash3(recapExperiment), intro = murmurhash3(introExperiment), images = murmurhash3(imageExperiment);
export const imagesEnabled = () => getUserExperimentBucket(images) === 1;

export function checkpointSession(rail: boolean) {
  const { authSession, currentUserId: account } = useUserStore.getState();
  const { generation, sessionId } = useLurkingStore.getState();
  if (!account || !authSession || !sessionId) return;
  const controller = new AbortController();
  const current = () => {
    const user = useUserStore.getState(), gw = useLurkingStore.getState();
    return !controller.signal.aborted && user.authSession === authSession && user.currentUserId === account && !!getCurrentUser() &&
      gw.connected && gw.generation === generation && gw.sessionId === sessionId &&
      !hidePersonalInformation(useStreamerMode.getState()) && getUserExperimentBucket(rail ? intro : feature) === 1;
  };
  if (!current()) return;
  return { account, sessionId, current, signal: controller.signal, revoke: () => controller.abort() };
}

export type CheckpointSession = NonNullable<ReturnType<typeof checkpointSession>>;
