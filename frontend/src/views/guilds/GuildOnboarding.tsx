import { useCallback, useEffect, useRef, useState } from "react";
import type { Guild } from "@/discord/types";
import { applyHooks } from "@/extensions/hooks";
import { t } from "@/i18n";
import type { Route } from "@/router";
import { showPane } from "@/router/panes";
import { useCurrentUser, useGuild, useMember, useUserStore } from "@/stores";
import type { ScreeningForm } from "@/stores/actions/memberScreening";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { loadRoleCounts, useRoleCounts } from "@/stores/actions/roleMembers";
import { useAccess } from "@/stores/channelAccess";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { onboardingProgress, onboardingRequired, saveOnboardingProgress, skipEmptyOnboarding, useOnboardingProgress, useOnboardingStore } from "@/stores/guildOnboarding";
import { useLurkingStore } from "@/stores/lurking";
import { finishWelcome, loadWelcome, restoreProgress, type Welcome } from "./onboarding";
import { OnboardingCover, OnboardingFailure, OnboardingFrame } from "./OnboardingFrame";
import { firstStep, OnboardingSteps } from "./OnboardingSteps";

export function GuildOnboarding({ route: { guildId } }: { route: Extract<Route, { name: "onboarding" }> }) {
  const guild = useGuild(guildId);
  const user = useCurrentUser();
  const member = useMember(guildId, user?.id);
  const auth = useUserStore((s) => s.authSession);
  const security = useAccountSecurityGeneration();
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  const access = useAccess(() => onboardingRequired(guildId));
  useEffect(() => showPane("page"), []);
  if (!access || !guild || !user || !member) return null;
  const connected = generation != null && !!auth;
  return <OnboardingFrame guild={guild}>
    {connected ? <Wizard key={`${user.id}:${generation}:${security}`} guild={guild} /> : <OnboardingCover guild={guild} ready={false} onStart={() => {}} />}
  </OnboardingFrame>;
}

interface Loaded { welcome: Welcome; rules: ScreeningForm | null; session: PrivatePanelSession }

function useWelcome(guildId: string, attempt: number) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const session = privatePanelSession(() => active && onboardingRequired(guildId));
    setLoaded(undefined);
    setFailed(false);
    void loadWelcome(guildId, session).then((result) => {
      if (!active) return;
      if (!result.welcome.enabled) return skipEmptyOnboarding(guildId);
      saveOnboardingProgress(guildId, restoreProgress(onboardingProgress(guildId), result.welcome, !!result.rules));
      setLoaded({ ...result, session });
    }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [guildId, attempt]);
  return { loaded, failed };
}

function Wizard({ guild }: { guild: Guild }) {
  const { id } = guild;
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");
  const { loaded, failed } = useWelcome(id, attempt);
  const progress = useOnboardingProgress(id);
  const sending = useOnboardingStore((s) => s.sending.has(id));
  const counts = useRoleCounts(id);
  const shown = useRef(progress.step);
  const entering = shown.current === "cover";
  useEffect(() => { shown.current = progress.step; }, [progress.step]);
  useEffect(() => { void loadRoleCounts(id, () => onboardingRequired(id)).catch(() => { }); }, [id]);
  const finish = useCallback(async () => {
    if (!loaded) return;
    setError("");
    try { await finishWelcome(loaded.session, loaded.welcome, new Set(onboardingProgress(id).answers), loaded.rules); }
    catch (reason) {
      if (!(reason instanceof DOMException && reason.name === "AbortError")) setError(t("4sILBU"));
    }
  }, [id, loaded]);
  const start = useCallback(() => {
    if (!loaded) return;
    const step = firstStep(loaded.welcome, loaded.rules);
    if (step == null) void finish();
    else saveOnboardingProgress(id, { step });
  }, [id, loaded, finish]);
  if (error && progress.step === "cover") return <OnboardingFailure title={t("CCmhpF")} message={error} action={t("w3ND8L")} onAction={() => void finish()} />;
  if (failed) return <OnboardingFailure title={t("CCmhpF")} message={t("4sILBU")} action={t("w3ND8L")} onAction={() => retry(attempt + 1)} />;
  if (!loaded || progress.step === "cover") return <OnboardingCover guild={guild} ready={!!loaded}
    duration={applyHooks("onboarding.introDuration", 3000, { guildId: id })} onStart={start} />;
  return <OnboardingSteps welcome={loaded.welcome} rules={loaded.rules} progress={progress} entering={entering} busy={sending} error={error} counts={counts}
    update={(patch) => { setError(""); saveOnboardingProgress(id, patch); }} finish={() => void finish()} />;
}
