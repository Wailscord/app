import { useCallback, useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import type { ScreeningForm } from "@/stores/actions/memberScreening";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { previewNewcomer } from "@/stores/actions/rolePreview";
import type { OnboardingDraft } from "@/stores/actions/serverOnboarding";
import { guideReady, guideStarted } from "@/stores/actions/serverOnboardingGuide";
import type { OnboardingProgress } from "@/stores/guildOnboarding";
import { newcomerPrompts } from "../onboarding";
import { OnboardingCover, OnboardingFailure, OnboardingFrame } from "../OnboardingFrame";
import { firstStep, OnboardingSteps } from "../OnboardingSteps";

interface Props {
  guild: Guild;
  value: OnboardingDraft;
  session: PrivatePanelSession;
  close(): void;
  done(): void;
}

export default function ServerOnboardingPreview({ guild, value, session, close, done }: Props) {
  const id = guild.id;
  const welcome = useMemo(() => newcomerPrompts(id, { ...value, enabled: true }), [id, value]);
  const [progress, setProgress] = useState<OnboardingProgress>({ step: "cover", answers: [] });
  const [entering, setEntering] = useState(true);
  const [rules, setRules] = useState<ScreeningForm | null>();
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const screening = guild.features.includes("MEMBER_VERIFICATION_GATE_ENABLED") && !guild.features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL");
  useEffect(() => {
    if (!screening) { setRules(null); return; }
    let mounted = true;
    void session.request<ScreeningForm>("GET", `/guilds/${id}/member-verification`, undefined, { with_guild: ["false"] }).then((data) => {
      if (!mounted) return;
      const terms = data?.form_fields?.find((field) => field.field_type === "TERMS");
      if (terms?.values?.length && terms.values.every((rule) => typeof rule === "string")) setRules({ version: data.version, form_fields: [terms] });
      else setRules(null);
    }, () => { if (mounted) fail(true); });
    return () => { mounted = false; };
  }, [screening, id, session, attempt]);
  function finish() {
    const answers = new Set(progress.answers);
    try { session.assertCurrent(); } catch { fail(true); return; }
    const channelIds = new Set(value.default_channel_ids), roles = new Set<string>();
    for (const prompt of welcome.prompts) for (const option of prompt.options) {
      if (!answers.has(option.id)) continue;
      for (const role of option.role_ids ?? []) roles.add(role);
      for (const channel of option.channel_ids ?? []) channelIds.add(channel);
    }
    const guide = guideStarted(value.guide) && guideReady(value.guide) ? value.guide : undefined;
    if (previewNewcomer(id, roles, { channelIds, guide })) done();
    else fail(true);
  }
  const first = firstStep(welcome, rules ?? null);
  const start = useCallback(() => {
    if (first == null) finish();
    else setProgress({ step: first, answers: [] });
  }, [first]);
  function reload() {
    setProgress({ step: "cover", answers: [] });
    setEntering(true);
    fail(false);
    setRules(undefined);
    retry(attempt + 1);
  }
  return <Modal size="xxl" className="obNewMemberPreview" title={t("PxbiAf")} onClose={close}>
    <OnboardingFrame guild={guild}>
      {failed ? <OnboardingFailure title={t("CCmhpF")} message={t("4sILBU")} action={t("w3ND8L")} onAction={reload} />
        : progress.step === "cover" ? <OnboardingCover guild={guild} ready={rules !== undefined} onStart={start} />
          : <OnboardingSteps preview welcome={welcome} rules={rules ?? null} progress={progress} entering={entering} busy={false} finish={finish}
            update={(patch) => { setEntering(false); setProgress((current) => ({ ...current, ...patch })); }} />}
    </OnboardingFrame>
  </Modal>;
}
