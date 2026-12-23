import { useState, type ReactNode } from "react";
import { Avatar, Button, Heading, Switch, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import {
  AnnouncementsIcon, ArrowSmallLeftIcon, ArrowSmallRightIcon, CheckmarkLargeIcon, CircleErrorIcon, ForumIcon,
  FriendsIcon, LinkIcon, SignPostIcon, TextIcon,
} from "@/icons";
import { proxied } from "@/platform/native";
import { useCurrentUser, useGuildChannels } from "@/stores";
import type { OnboardingDraft } from "@/stores/actions/serverOnboarding";
import { guideReady, guideStarted } from "@/stores/actions/serverOnboardingGuide";
import { onboardingCounts } from "@/stores/actions/serverOnboardingPrompts";
import { displayName } from "@/utils";
import { ToggleSetting } from "@/views/settings/ui";
import { OnboardingExamples, OnboardingMode } from "./ServerOnboardingPrompts";

const testimonials = [
  ["FUUXXk", "RZVpuo", "avatars/302407541994946561/bb3fd59e6c2ea0a86a2bdabf5dff7856"],
  ["JAXvDe", "xyrlg7", "avatars/433499434098229249/b6d433308debef625537e33df04023e5"],
  ["Wj9Djq", "o/LQMi", "avatars/555460020494663691/599bfcdb0b0700b415f4c695890f272c"],
  ["ALsMNZ", "uvM+xc", "guilds/936317138904440892/users/125526751064489984/avatars/f35679626acac9943e102533fc170d41"],
] as const;

function Testimonials() {
  const [index, show] = useState(0);
  const [text, label, avatar] = testimonials[index];
  const shift = (delta: number) => show((index + delta + testimonials.length) % testimonials.length);
  return <section className="obTestimonials">
    <blockquote aria-live="polite" key={index}>
      <Text variant="body-sm/medium">{tx(text, { testimonialHook: (content, key) => <strong key={key}>{content}</strong> })}</Text>
      <Text variant="body-sm/medium"><Avatar size={16} aria-hidden src={proxied(`https://cdn.discordapp.com/${avatar}.webp?size=80`)} />{t(label)}</Text>
    </blockquote>
    <Button size="small" variant="icon-only" icon={ArrowSmallLeftIcon} aria-label={t("13/7kX")} onClick={() => shift(-1)} />
    <Button size="small" variant="icon-only" icon={ArrowSmallRightIcon} aria-label={t("PDTjLN")} onClick={() => shift(1)} />
  </section>;
}

const sampleAnswers = [["Jh9uif", "ATF45v", "\u{1F9D9}"], ["nGt+MV", "30uo7D", "\u{1F3A4}"], ["hOMH5o", "5Z5sgj", "\u{1F440}"]] as const;

export function SampleQuestion({ short }: { short?: boolean }) {
  return <>
    {short ? <Text variant="body-sm/semibold" color="text-strong">{t("nTI2mQ")}</Text> : <Heading level={3} variant="heading-sm/semibold">{t("g1OQtu")}</Heading>}
    {sampleAnswers.slice(0, short ? 2 : 3).map(([label, title, mark], i) =>
      <Text key={title} className="obSample" data-on={!i} variant="body-sm/medium"><span role="img" aria-label={t(label)}>{mark}</span>{t(title)}{!i && <CheckmarkLargeIcon size="sm" />}</Text>)}
    <Text variant={short ? "footnote/normal" : "body-xs/normal"}>{tx(short ? "hGwDPV" : "8XLD3r")}</Text>
  </>;
}

function Example({ title, body, children }: { title: MessageKey; body: MessageKey; children: ReactNode }) {
  return <div className="obLandingExample"><div>{children}</div><div>
    <Heading level={3} variant="heading-sm/semibold">{t(title)}</Heading><Text variant="body-sm/normal">{t(body)}</Text>
  </div></div>;
}

export function OnboardingLanding({ start }: { start(): void }) {
  const user = useCurrentUser();
  return <div className="obLanding">
    <div className="obIntroduction">
      <img alt="" width={288} height={192} src={proxied("https://cdn.discordapp.com/assets/content/c986e25b68c670ea6533709a908e2a6b35a8eaaa49e3e0a0dce08a8d9bf6ba35.svg")} />
      <Heading variant="heading-xl/semibold">{t("GnKOAx")}</Heading>
      <Text variant="body-md/normal">{t("SJRFJj")}</Text>
      <Button onClick={start}>{t("RzWDqY")}</Button>
    </div>
    <Testimonials />
    <Example title="Z7kqKZ" body="di3UC5">
      <SampleQuestion />
    </Example>
    <Example title="O4jYEh" body="l/l/Gw">
      <Text variant="body-sm/normal">{t("hIWAft").replace("[@username]", () => `@${user ? displayName(user) : "username"}`)}</Text>
      {([["47zu7B", "amoSN/"], ["EZfTKE", "/sYelW"]] as const).map(([title, detail]) => <div key={title} className="obSample">
        <div><Text variant="body-md/medium">{t(title)}</Text><Text variant="body-xs/normal">{t(detail)}</Text></div><CheckmarkLargeIcon size="sm" />
      </div>)}
    </Example>
    <Example title="3T9aHG" body="dA7Cag">
      {(["MXJozL", "Pkj0f6", "imVD+u", "Pj/Wpt"] as const).map((key, index) => {
        const Icon = index === 0 ? AnnouncementsIcon : index === 3 ? ForumIcon : TextIcon;
        return <Text key={key} variant="body-md/medium" className="obSample" data-on={index < 2}><Icon size="sm" />{t(key)}
          {index < 2 && <CheckmarkLargeIcon size="sm" />}</Text>;
      })}
    </Example>
  </div>;
}

export const steps = ["safety", "channels", "questions", "guide", "review"] as const;
export type EditorPage = typeof steps[number] | "landing" | "connections";
const education = {
  safety: ["e6spZv", "8ega11"], channels: ["nRE3tc", "y08PCJ"], questions: ["VkaI6l", "TVGk1c"], guide: ["3SM68F", "eamP2+"],
} as const;

export function StepEducation({ page, dismiss }: { page: keyof typeof education; dismiss(): void }) {
  const [title, body] = education[page];
  return <section className="obEducation">
    <Text color="text-muted" variant="body-xs/semibold">{t("tCQ3H8", { number: steps.indexOf(page) + 1 })}</Text>
    <Heading variant="heading-lg/semibold">{t(title)}</Heading><Text variant="body-sm/normal">{t(body)}</Text>
    <Button onClick={dismiss}>{t("TbzK3w")}</Button>
  </section>;
}

export function Progress({ page, advanced, disabled, select }: {
  page: EditorPage; advanced: boolean; disabled: boolean; select(page: EditorPage): void;
}) {
  const labels = ["Me5Mma", advanced ? "8mGhOy" : "vxpuTd", advanced ? "vb6J5g" : "ZpdQqK", "KVOukh", "oVzkiA"] as const;
  return <nav className="obProgress" aria-label={t("LdxCK/")}>{steps.map((key, i) => <button key={key} type="button"
    disabled={disabled || key === "review"} aria-current={page === key ? "step" : undefined} onClick={() => select(key)}>
    <Text variant="body-xs/medium" color={key === page ? "text-brand" : "text-muted"}>{t(labels[i], { stepNumber: i + 1 })}</Text>
  </button>)}</nav>;
}

interface OverviewProps {
  guild: Guild;
  value: OnboardingDraft;
  busy: boolean;
  completed: boolean;
  connections: boolean;
  edit(page: EditorPage): void;
  toggle(): void;
  toggleGuide(): void;
  changeMode(mode: number): void;
  preview(): void;
}

function Entry({ title, description, started, warning, icon, onClick, busy, completed, children }: {
  title: MessageKey; description: ReactNode; started: boolean; warning?: "required" | "warning"; icon: ReactNode;
  busy: boolean; completed: boolean; onClick(): void; children?: ReactNode;
}) {
  const label = warning === "required" ? "EkokLy" : warning === "warning" ? "yTa+di" : "rPnzRf";
  return <div className="obReviewRow">
    {icon}
    <div><Heading variant="heading-sm/semibold" level={3}>{t(title)}</Heading>
      <Text variant="body-xs/normal" color={warning === "required" ? "text-feedback-critical" : "text-default"}>{description}</Text>
    </div>
    <div className="obReviewActions">
      {started && (!completed || warning) && <Text variant="body-xs/semibold"
        color={!warning ? "text-feedback-positive" : warning === "warning" ? "text-feedback-warning" : "text-feedback-critical"}>
        {warning ? <CircleErrorIcon size="xs" /> : <CheckmarkLargeIcon size="xs" />} {t(label)}
      </Text>}
      {children}
      <Button size="small" variant="secondary" disabled={busy} onClick={onClick}
        icon={started ? undefined : ArrowSmallRightIcon} iconPosition="end">{t(started ? "bt75uw" : "0GWElc")}</Button>
    </div>
  </div>;
}

export function OnboardingOverview({ guild, value, busy, completed, edit, connections, preview, toggle, changeMode, toggleGuide }: OverviewProps) {
  useGuildChannels(guild.id);
  const { defaults, fromQuestions, total, covered } = onboardingCounts(guild, value);
  const advanced = value.mode === 1;
  const hasGuide = guideStarted(value.guide), ready = guideReady(value.guide);
  const count = value.connections.length;
  const missesCoverage = total > 0 && covered / total < 0.85;
  return <div className="obOverview">
    {completed && <>
      <Heading variant="heading-lg/semibold">{t("mhxUsE")}</Heading>
      <Text variant="body-md/normal">{t("GtWdQH")}</Text>
      <Text className="obPromptLinks" variant="body-sm/medium" color="text-link" inert={busy}>
        <OnboardingExamples /><button className="obPromptLink" type="button" onClick={preview}>{t("6gsjdM")}</button>
        <OnboardingMode busy={busy} mode={value.mode} changeMode={changeMode} />
      </Text>
      <aside><Heading variant="heading-sm/semibold" level={3}>{t("WslWRL")}</Heading>
        <ul><li>{t("z9k21H")}</li><li>{t("t1Lele")}</li></ul></aside>
    </>}
    <section className="obReviewPanel">
      {completed ? <ToggleSetting title={t(value.enabled ? "MBdTCZ" : "Wslim+")} subtitle={t(value.enabled ? "LokpLi" : "nBIyJp")}
        value={value.enabled} onChange={toggle} disabled={busy} /> : <div className="obActivation">
        <div><Heading variant="heading-sm/semibold">{t("FcIcT8")}</Heading><Text variant="body-xs/normal">{t("ockHVS")}</Text></div>
        <div className="obReviewActions"><Button size="small" variant="secondary" disabled={busy} onClick={preview}>{t("6gsjdM")}</Button>
          <Button size="small" disabled={busy} onClick={toggle}>{t("Yz7hsB")}</Button></div>
      </div>}
      <Entry title={advanced ? "YZookV" : "4GSygh"} started={!!defaults || advanced} icon={<TextIcon />} completed={completed} busy={busy}
        description={t(advanced ? "nHwnLK" : "HxEwSv", { numDefaultChannels: defaults, numFromQuestions: fromQuestions })} onClick={() => edit("channels")} />
      {connections && <Entry title="oL60eW" started={!!count} icon={<LinkIcon />} completed={completed} busy={busy}
        description={count ? t("9swnQZ", { count }) : t("3d3Cd5")} onClick={() => edit("connections")} />}
      <Entry title={advanced ? "AGjtFv" : "dqCzoT"} started={!!value.prompts.length} icon={<FriendsIcon />} completed={completed} busy={busy}
        warning={missesCoverage ? "warning" : undefined} onClick={() => edit("questions")}
        description={tx("iuNisr", { numChannels: covered, numTotalChannels: total, channelsHook: (children, key) =>
          <strong key={key} style={{ color: missesCoverage ? "var(--status-warning)" : "var(--text-strong)" }}>{children}</strong> })} />
      <Entry title="mRHqsj" started={hasGuide} icon={<SignPostIcon />} completed={completed} busy={busy} onClick={() => edit("guide")}
        warning={!ready ? "required" : undefined} description={t(!ready ? "wXFbgZ" : hasGuide ? "GMOwOD" : "wHOoyE")}>
        {hasGuide && value.enabled && <Switch aria-label={t("mRHqsj")} checked={value.guide.enabled} disabled={busy || !ready} onChange={toggleGuide} />}
      </Entry>
    </section>
    {!completed && (guild.verification_level ?? 0) >= 4 && <Text variant="body-sm/medium" color="text-muted"><CircleErrorIcon size="xs" /> {t("HVoKZ5")}</Text>}
  </div>;
}
