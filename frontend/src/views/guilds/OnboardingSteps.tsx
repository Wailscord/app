import { useEffect, useRef, useState } from "react";
import { Heading, Text } from "@/components/common";
import { t } from "@/i18n";
import { Markdown, parseTopic } from "@/markdown";
import type { ScreeningForm } from "@/stores/actions/memberScreening";
import type { OnboardingProgress } from "@/stores/guildOnboarding";
import { AnswerHelp } from "./AnswerHelp";
import { toggleAnswer, type Choice, type Question } from "./channelRoleAnswers";
import type { Welcome } from "./onboarding";
import { OnboardingDropdown } from "./OnboardingChoices";
import { OnboardingOption } from "./OnboardingOption";
import { OnboardingPage } from "./OnboardingFrame";
import { useLinkedConnections, WelcomeConnections } from "./WelcomeConnections";

export interface StepsProps {
  welcome: Welcome;
  rules: ScreeningForm | null;
  progress: OnboardingProgress;
  entering: boolean;
  busy: boolean;
  error?: string;
  preview?: boolean;
  counts?: ReadonlyMap<string, number>;
  update(patch: Partial<OnboardingProgress>): void;
  finish(): void;
}

export const firstStep = ({ prompts, connections }: Welcome, rules: ScreeningForm | null) =>
  connections.length ? "connections" : prompts.length ? 0 : rules ? "rules" : undefined;

const peopleInCommon = ({ role_ids }: Choice, counts?: ReadonlyMap<string, number>) => Math.max(0, ...role_ids?.map((id) => counts?.get(id) ?? 0) ?? []);

function Choices({ prompt, answers, busy, counts, choose }: {
  prompt: Question; answers: ReadonlySet<string>; busy: boolean; counts?: ReadonlyMap<string, number>; choose(id: string): void;
}) {
  if (prompt.type === 1) return <OnboardingDropdown prompt={prompt} answers={answers} disabled={busy} choose={choose} />;
  return <div className="guildWelcomeGrid">{prompt.options.map((option) => <OnboardingOption key={option.id} option={option} disabled={busy}
    selected={answers.has(option.id)} people={peopleInCommon(option, counts)} onSelect={() => choose(option.id)} />)}</div>;
}

function QuestionStep({ welcome, rules, progress, entering, busy, error, counts, update, finish, index }: StepsProps & { index: number }) {
  const { guild_id: guildId, prompts, connections } = welcome;
  const prompt = prompts[index];
  const answers = new Set(progress.answers);
  const chosen = prompt.options.filter((option) => answers.has(option.id));
  const last = index === prompts.length - 1 && !rules;
  const missing = prompt.required && !chosen.length;
  return <OnboardingPage entering={entering} busy={busy} error={error} help={<AnswerHelp guildId={guildId} prompt={prompt} chosen={chosen} />}
    back={index > 0 ? () => update({ step: index - 1 }) : connections.length ? () => update({ step: "connections" }) : undefined}
    next={{ action: last ? "finish" : chosen.length ? "next" : "skip", disabled: missing, hint: missing ? t("dA1dSf") : undefined,
      run: last ? finish : () => update({ step: index + 1 < prompts.length ? index + 1 : "rules" }) }}>
    <div className="guildWelcomeCount">
      <Text variant="body-sm/medium" color="text-muted">{t("isV0NW", { currentQuestion: index + 1, questionCount: prompts.length })}</Text>
      {prompt.required && <><i /><Text variant="body-sm/medium" color="text-brand">{t("Ur8Vrt")}</Text></>}
    </div>
    <Heading id="welcome-title" className="guildWelcomeQuestion" variant="heading-xl/semibold" color="text-strong">{prompt.title}</Heading>
    <Choices prompt={prompt} answers={answers} busy={busy} counts={counts} choose={(id) => update({ answers: [...toggleAnswer(answers, prompt, id)] })} />
  </OnboardingPage>;
}

function RulesStep({ welcome: { prompts, connections }, rules, entering, busy, error, update, finish }: StepsProps) {
  const [read, setRead] = useState(false);
  const scroller = useRef<HTMLDivElement>(null), end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!end.current) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setRead(true); }, { root: scroller.current });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, []);
  const previous = prompts.length ? prompts.length - 1 : connections.length ? "connections" : undefined;
  const values = rules?.form_fields[0].values ?? [];
  return <OnboardingPage shaded scroller={scroller} entering={entering} busy={busy} error={error} help={t(read ? "arAe3I" : "D0CVAc")}
    back={previous == null ? undefined : () => update({ step: previous })} next={{ action: "finish", disabled: !read, run: finish }}>
    <Text variant="body-sm/medium" color="text-muted">{t("b1JC+l")}</Text>
    <Heading id="welcome-title" variant="heading-xl/semibold">{t("prJqwT")}</Heading>
    <div className="guildWelcomeRules">{values.map((rule, index) => <div key={index} ref={index === values.length - 1 ? end : undefined}>
      <Text variant="body-sm/normal" color="text-muted">{index + 1}.</Text>
      <Text variant="body-sm/normal"><Markdown nodes={parseTopic(rule)} /></Text>
    </div>)}</div>
  </OnboardingPage>;
}

function ConnectionsStep({ welcome: { prompts, connections }, rules, entering, busy, error, preview, update, finish }: StepsProps) {
  const linked = useLinkedConnections(connections, !preview);
  const last = !prompts.length && !rules;
  return <OnboardingPage entering={entering} busy={busy} error={error} next={{ action: !linked.any ? "skip" : last ? "finish" : "next", disabled: false,
    run: last ? finish : () => update({ step: prompts.length ? 0 : "rules" }) }}>
    <div className="guildWelcomeConnect">
      <Heading id="welcome-title" variant="heading-xl/semibold">{t("eDVMrA")}</Heading>
      <Text color="text-muted">{t("BozOXu")}</Text>
    </div>
    <WelcomeConnections connections={connections} linked={linked} preview={preview} />
  </OnboardingPage>;
}

export function OnboardingSteps(props: StepsProps) {
  const { step } = props.progress;
  if (step === "connections") return <ConnectionsStep {...props} />;
  if (step === "rules") return <RulesStep {...props} />;
  return typeof step === "number" && props.welcome.prompts[step] ? <QuestionStep key={step} {...props} index={step} /> : null;
}
