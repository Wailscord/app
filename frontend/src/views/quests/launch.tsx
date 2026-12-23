import { useQuestStore, enrollQuest, questActivityId } from "@/stores/quests";
import { getPublicActivity, useApplications } from "@/stores/applications";
import { activityAvailableHere } from "@/stores/cloudPlay";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { useUserStore } from "@/stores/user";
import { useActivityLaunch, usePublicActivity } from "@/views/discoverApps/actions";
import { openAlert } from "@/views/menus/alert";
import { t } from "@/i18n";
import { questTasks, type Quest } from "./data";
import { openPhoneDialog, openSuspendedDialog } from "./dialogs";
import { openConnectAccount, openJoinServer } from "./TaskModals";
import { openVideoQuest } from "./VideoDialog";
import { isActivityQuest, isInGameQuest, isMobileVideoQuest, isServerQuest, isVideoQuest, type QuestSurface } from "./state";

export const isSuspended = (now = Date.now()) => Date.parse(useQuestStore.getState().suspendedUntil ?? "") > now;

export function useQuestActivity(quest: Quest): (() => void) | undefined {
  const task = questTasks(quest).find((entry) => entry.type === "PLAY_ACTIVITY" || entry.type === "ACHIEVEMENT_IN_ACTIVITY");
  const id = task?.applications?.[0]?.id;
  const app = usePublicActivity(id);
  useUserStore((state) => state.countryCode);
  useApplicationTestMode((state) => state.applicationId);
  useApplications((state) => state.revision);
  const available = !!app && !!id && activityAvailableHere(app) && !isApplicationInTestMode(id);
  const launch = useActivityLaunch(available ? app : undefined);
  if (!task || !launch || !id) return;
  return () => {
    const current = useQuestStore.getState().quests.get(quest.id);
    if (current && !isApplicationInTestMode(id) && getPublicActivity(id) === app && questActivityId(current, task) === id) launch();
  };
}

export function questStep(quest: Quest, launch: (() => void) | undefined, surface: QuestSurface): (() => void) | undefined {
  if (isServerQuest(quest)) return () => openJoinServer(quest);
  if (isMobileVideoQuest(quest)) return () => openPhoneDialog(quest);
  if (isVideoQuest(quest)) return () => openVideoQuest(quest, surface);
  if (isActivityQuest(quest)) return launch;
  return isInGameQuest(quest) ? () => openConnectAccount(quest) : undefined;
}

export const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";
export async function acceptQuest(quest: Quest, surface: QuestSurface, next?: () => void): Promise<boolean> {
  if (isSuspended()) { openSuspendedDialog(); return false; }
  try { await enrollQuest(quest.id, surface); }
  catch (error) {
    if (!isAbort(error)) openAlert({ title: t("R0RpRX"), body: t("OXD41D") });
    return false;
  }
  next?.();
  return true;
}
