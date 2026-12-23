import { useEffect } from "react";
import { Notice } from "@/components/common/Notice";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { useGuildStore } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useSelectedGuildId } from "@/stores/selected";
import { hideSurvey, loadSurvey, markSurveySeen, surveyFits, surveysDue, useSurveys, type Survey } from "@/stores/surveys";
import { openModal } from "@/views/menus/shared";
import { openEmbeddedSurvey } from "@/views/surveys/EmbeddedSurvey";
import { NativeSurvey } from "@/views/surveys/NativeSurvey";

function start(survey: Survey) {
  if (survey.native) openModal((close) => <NativeSurvey id={survey.id} title={survey.title} onClose={close} />);
  else if (survey.embedded) void openEmbeddedSurvey(survey.id).catch(() => showToast(t("F8FvUy"), { kind: "error" }));
  else openContentLink(survey.url);
  hideSurvey(survey);
}

export function SurveyNotice() {
  const ready = useLurkingStore((state) => state.connected && !!state.sessionId), viewing = useSelectedGuildId();
  useGuildStore((state) => state.v);
  const current = useSurveys((state) => state.current);
  const survey = current && !current.nps && surveyFits(current, viewing) ? current : null;
  useEffect(() => { if (ready && surveysDue()) void loadSurvey().catch(() => { }); }, [ready]);
  useEffect(() => { if (survey) void markSurveySeen(survey).catch(() => { }); }, [survey]);
  if (!survey) return null;
  return <Notice kind="info" message={survey.prompt} onDismiss={() => hideSurvey(survey)} action={{ text: survey.cta, onClick: () => start(survey) }} />;
}
