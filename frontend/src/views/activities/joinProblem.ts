import type { MainActivityApplication } from "@/discord/mainActivity";
import { t, type MessageKey } from "@/i18n";
import { activityJoinProblem } from "@/stores/channelActivity";
import { openAlert } from "@/views/menus/alert";

const specific: readonly MessageKey[] = ["4WuFRE", "UXoQTp", "pKLV22"];

export function activityFailed(body: string) {
  openAlert({ title: t("PtobXW"), body });
}

export function showActivityProblem(app: MainActivityApplication, channelId: string, running: boolean) {
  const problem = activityJoinProblem(app, channelId);
  if (problem !== "hHGrWz") activityFailed(t(specific.includes(problem) ? problem : "FUCQco"));
  else if (running) openAlert({ title: t("otsg2R"), body: t("/Yx5qX") });
  else activityFailed(t(problem));
}
