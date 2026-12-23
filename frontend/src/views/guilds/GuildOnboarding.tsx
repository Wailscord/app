import { useEffect, useRef, useState } from "react";
import { Anchor, Button, Spinner, Text, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { applyHooks } from "@/extensions/hooks";
import { t, tx } from "@/i18n";
import { ArrowLargeLeftIcon, ArrowLargeRightIcon } from "@/icons";
import { getRoute, navigate, type Route } from "@/router";
import { useCurrentUser, useGuild, useMember, useUserStore } from "@/stores";
import { fetchScreening, type ScreeningForm, useScreeningStore } from "@/stores/actions/memberScreening";
import { loadRoleCounts, useRoleCounts } from "@/stores/actions/roleMembers";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useAccess } from "@/stores/channelAccess";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { onboardingRequired, skipEmptyOnboarding, useOnboardingStore } from "@/stores/guildOnboarding";
import { useLurkingStore } from "@/stores/lurking";
import { guildIconURL, guildSplashURL } from "@/utils/cdn";
import { AnswerHelp } from "./AnswerHelp";
import { Choices } from "./ChannelsAndRoles";
import { toggleAnswer } from "./channelRoleAnswers";
import { finishWelcome, loadWelcome, screeningStep, type Welcome } from "./onboarding";
import { guildAcronym } from "./ordering";
import { WelcomeConnections } from "./WelcomeConnections";
import "./guildOnboarding.css";

type Destination = Extract<Route, { name: "onboarding" }>;

export function GuildOnboarding({ route }: { route: Destination }) {
  const { guildId } = route;
  const guild = useGuild(guildId);
  const user = useCurrentUser();
  const member = useMember(guildId, user?.id);
  const auth = useUserStore((s) => s.authSession);
  const security = useAccountSecurityGeneration();
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  const access = useAccess(() => onboardingRequired(guildId));
  if (!access || !guild || !user || !member) return null;
  const splash = guildSplashURL(guild);
  return <div className="guildWelcome">
    {splash && <img className="guildWelcomeSplash" src={splash} alt="" />}
    {generation == null || !auth ? <Spinner /> : <Wizard key={`${user.id}:${generation}:${member.joined_at}:${security}`}
      route={route} guild={guild} account={user.id} />}
  </div>;
}

type Loaded = { welcome: Welcome; session: PrivatePanelSession; signal: AbortSignal };

function Wizard({ route, guild, account }: { route: Destination; guild: Guild; account: string }) {
  const id = guild.id;
  const [loaded, setLoaded] = useState<Loaded>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const [intro, setIntro] = useState(true);
  const sending = useOnboardingStore((s) => s.sending.has(id));
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const session = privatePanelSession(() => !signal.aborted && getRoute() === route && onboardingRequired(id));
    setLoaded(undefined);
    setError(false);
    void loadWelcome(id, session).then((welcome) => {
      if (signal.aborted) return;
      if (!welcome.prompts.length && skipEmptyOnboarding(id)) return;
      setLoaded({ welcome, session, signal });
    }, () => { if (!signal.aborted) setError(true); });
    return () => controller.abort();
  }, [id, route, attempt]);
  useEffect(() => {
    if (!intro || !loaded?.welcome.prompts.length) return;
    const timer = setTimeout(() => setIntro(false), applyHooks("onboarding.introDuration", 3000, { guildId: id }));
    return () => clearTimeout(timer);
  }, [intro, loaded, id]);
  if (error || loaded && !loaded.welcome.prompts.length) return <div className="guildWelcomeCover">
    <h1>{t("CCmhpF")}</h1>
    <p role="alert">{t(error ? "4sILBU" : "gRAHcZ")}</p>
    <Button onClick={() => retry(attempt + 1)}>{t(error ? "w3ND8L" : "VVFjAC")}</Button>
  </div>;
  if (intro || !loaded) return <>
    <div className="guildWelcomeCover">
      {guild.icon ? <img alt="" src={guildIconURL(guild, 256)} /> : <div className="guildWelcomeInitials">{guildAcronym(guild.name)}</div>}
      <p>{tx("j59F/c", { guildName: guild.name })}</p>
      <h1>{t("Alcl/e")}</h1>
      {loaded && !sending ? <Button onClick={() => setIntro(false)}>{t("VVFjAC")}</Button> : <Spinner />}
    </div>
    <p className="guildWelcomePrivacy">{tx("kI6UoD", { privacyLink: "https://discord.com/privacy",
      $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</p>
  </>;
  return <Steps key={attempt} {...loaded} account={account} sending={sending} reload={() => retry(attempt + 1)} />;
}

function useRules(id: string, account: string, showRules: boolean, setError: (message: string) => void, preview?: ScreeningForm) {
  const [rules, setRules] = useState<ScreeningForm>();
  const [read, setRead] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const endOfRules = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!showRules) return;
    let active = true;
    setRead(false);
    if (preview) { setRules(preview); return; }
    setRules(undefined);
    void fetchScreening(id, account).then((form) => {
      if (active) setRules(form);
    }, () => { if (active) setError(t("4sILBU")); });
    return () => { active = false; };
  }, [id, account, showRules, preview]);
  useEffect(() => {
    if (!showRules || !endOfRules.current || !scroller.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setRead(true);
    }, { root: scroller.current });
    observer.observe(endOfRules.current);
    return () => observer.disconnect();
  }, [showRules, rules]);
  return { rules, read, scroller, endOfRules };
}

type StepsProps = { welcome: Welcome; account: string; sending: boolean; reload(): void } & (
  (Loaded & { preview?: undefined }) | { preview: { rules?: ScreeningForm; finish(answers: Set<string>): void } }
);

export function Steps(props: StepsProps) {
  const { welcome, account, sending, reload, preview } = props;
  const { guild_id: id, prompts, connections } = welcome;
  const first = connections.length ? -1 : 0;
  const [position, setStep] = useState(first);
  const [answers, setAnswers] = useState(() => new Set<string>());
  const [error, setError] = useState("");
  useScreeningStore((s) => s.requests.get(id));
  const counts = useRoleCounts(id);
  useEffect(() => { if (!preview) void loadRoleCounts(id, () => onboardingRequired(id)).catch(() => { }); }, [id, preview]);
  const required = useAccess(() => preview ? (preview.rules ? "rules" : undefined) : screeningStep(id, account));
  const step = !required && position === prompts.length ? position - 1 : position;
  const prompt = prompts[step];
  const atGate = step === prompts.length;
  const showRules = atGate && required === "rules";
  const { rules, read, scroller, endOfRules } = useRules(id, account, showRules, setError, preview?.rules);
  const verification = atGate && (required === "verification" || showRules && rules &&
    (rules.form_fields.length !== 1 || rules.form_fields[0].field_type !== "TERMS"));
  const waiting = sending || atGate && required === "waiting";
  const answered = prompt?.options.some((option) => answers.has(option.id));
  const missing = prompt?.required && !answered;
  const finish = !verification && (atGate || step === prompts.length - 1 && !required);
  const skip = !finish && !atGate && !answered && !missing;
  const disabled = waiting || missing || !!(showRules && !verification && (!rules || !read));
  function go(next: number) {
    setError("");
    setStep(next);
  }
  async function next() {
    if (disabled) return;
    if (verification) return preview ? preview.finish(answers) : navigate(`/member-verification/${id}`);
    if (!finish) return go(step + 1);
    setError("");
    if (props.preview) return props.preview.finish(answers);
    try { await finishWelcome(props.session, welcome, answers, showRules ? rules : undefined, props.signal); }
    catch (e) {
      if (!props.signal.aborted) setError(e instanceof Error && e.message === t("PD09Sl") ? e.message : t("4sILBU"));
    }
  }
  const advance = <Button disabled={disabled} submitting={waiting} variant={skip ? "secondary" : "brand"} onClick={() => void next()}
    icon={finish ? undefined : ArrowLargeRightIcon} iconPosition="end">{t(finish ? "8SuVoE" : skip ? "5Wxrcd" : "PDTjLN")}</Button>;
  return <section className="guildWelcomePrompt" aria-labelledby="welcome-title" aria-busy={waiting}>
    <div key={step} ref={scroller} className="guildWelcomeScroll scroller-base scroller-thin" aria-live="polite">
      {step === -1 ? <WelcomeConnections connections={connections} preview={!!preview} /> : prompt ? <>
        <Text variant="body-sm/medium" color="text-subtle">{t("isV0NW", { currentQuestion: step + 1, questionCount: prompts.length })}
          {prompt.required && <span className="guildWelcomeRequired">{t("Ur8Vrt")}</span>}</Text>
        <h1 id="welcome-title">{prompt.title}</h1>
        <fieldset disabled={waiting} aria-labelledby="welcome-title" className={prompt.type === 1 ? "" : "guildWelcomeGrid"}>
          <Choices prompt={prompt} answers={answers} toggle={(choice) => setAnswers((prev) => toggleAnswer(prev, prompt, choice))}
            disabled={waiting} guildId={id} counts={counts} />
        </fieldset>
      </> : <>
        <Text variant="body-sm/medium" color="text-subtle">{t("b1JC+l")}</Text>
        <h1 id="welcome-title">{t(verification ? "DrEEC8" : showRules ? "prJqwT" : "ZTNur7")}</h1>
        {showRules && !verification && rules && <ol className="guildWelcomeRules">{rules.form_fields[0].values?.map((rule, index, list) =>
          <li key={index}>{rule}{index === list.length - 1 && <span ref={endOfRules} className="guildWelcomeEnd" />}</li>)}</ol>}
        {(waiting || showRules && !rules && !error) && <Spinner />}
      </>}
    </div>
    {error && <div role="alert" className="guildWelcomeError"><Text color="text-feedback-critical">{error}</Text>
      <Button variant="link" size="small" onClick={reload}>{t("w3ND8L")}</Button></div>}
    <footer>
      {step > first && <Button disabled={waiting} variant="secondary" icon={ArrowLargeLeftIcon} onClick={() => go(step - 1)}>{t("13/7kX")}</Button>}
      <div>
        {prompt && <Text variant="body-xs/normal" color="text-muted">
          <AnswerHelp guildId={id} prompt={prompt} chosen={prompt.options.filter((option) => answers.has(option.id))} /></Text>}
        {showRules && !verification && <Text variant="body-xs/normal" color="text-subtle">{t(read ? "arAe3I" : "D0CVAc")}</Text>}
        {missing ? <Tooltip text={t("dA1dSf")}><span>{advance}</span></Tooltip> : advance}
      </div>
    </footer>
  </section>;
}
