import { Fragment, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import { Avatar, Button, FormDivider, Heading, Switch, Text } from "@/components/common";
import { springEasing } from "@/components/common/layer/motion";
import type { Guild } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import {
  AnnouncementsIcon, ArrowSmallLeftIcon, ArrowSmallRightIcon, CheckmarkLargeIcon, CircleCheckIcon, CircleErrorIcon, CrownIcon,
  ForumIcon, FriendsIcon, LinkIcon, SignPostIcon, TextIcon, type IconProps,
} from "@/icons";
import { proxied } from "@/platform/native";
import { useCurrentUser, useGuildChannels, useMember } from "@/stores";
import type { OnboardingDraft } from "@/stores/actions/serverOnboarding";
import { guideReady, guideStarted } from "@/stores/actions/serverOnboardingGuide";
import { onboardingCounts } from "@/stores/actions/serverOnboardingPrompts";
import { displayAvatarURL, displayName } from "@/utils";
import { ToggleSetting } from "@/views/settings/ui";
import { OnboardingExamples, OnboardingMode } from "./ServerOnboardingPrompts";
import "./serverOnboarding.css";

const testimonials = [
  ["FUUXXk", "RZVpuo", "avatars/302407541994946561/bb3fd59e6c2ea0a86a2bdabf5dff7856"],
  ["JAXvDe", "xyrlg7", "avatars/433499434098229249/b6d433308debef625537e33df04023e5"],
  ["Wj9Djq", "o/LQMi", "avatars/555460020494663691/599bfcdb0b0700b415f4c695890f272c"],
  ["ALsMNZ", "uvM+xc", "guilds/936317138904440892/users/125526751064489984/avatars/f35679626acac9943e102533fc170d41"],
] as const;

const slide = springEasing({ tension: 170, friction: 26 });
const slideTiming = `${slide.duration}ms ${slide.easing} both`;

function Testimonial({ index, direction, leaving, onLeft }: { index: number; direction: number; leaving?: boolean; onLeft?(): void }) {
  const [text, label, avatar] = testimonials[index];
  return <blockquote aria-hidden={leaving} data-leaving={leaving} onAnimationEnd={onLeft}
    style={{ "--ob-direction": direction, animation: direction ? `${leaving ? "ob-slide-out" : "ob-slide-in"} ${slideTiming}` : undefined } as CSSProperties}>
    <Text variant="body-sm/medium">{tx(text, { testimonialHook: (content, key) => <strong key={key}>{content}</strong> })}</Text>
    <Text variant="body-sm/medium"><Avatar size={16} aria-hidden src={proxied(`https://cdn.discordapp.com/${avatar}.webp?size=80`)} />{t(label)}</Text>
  </blockquote>;
}

function Testimonials() {
  const [{ index, direction, previous }, show] = useState<{ index: number; direction: number; previous?: number }>({ index: 0, direction: 0 });
  const shift = (delta: number) => show({ index: (index + delta + testimonials.length) % testimonials.length, direction: delta, previous: index });
  return <section className="obTestimonials">
    <div aria-live="polite">
      {previous != null && <Testimonial key={`${previous}-${index}`} index={previous} direction={direction} leaving
        onLeft={() => show({ index, direction })} />}
      <Testimonial key={index} index={index} direction={direction} />
    </div>
    <div className="obTestimonialControls">
      <Button size="small" variant="secondary" icon={ArrowSmallLeftIcon} aria-label={t("13/7kX")} onClick={() => shift(-1)} />
      <Button size="small" variant="secondary" icon={ArrowSmallRightIcon} aria-label={t("PDTjLN")} onClick={() => shift(1)} />
    </div>
  </section>;
}

const sampleAnswers = [["Jh9uif", "ATF45v", "\u{1F9D9}"], ["nGt+MV", "30uo7D", "\u{1F3A4}"], ["hOMH5o", "5Z5sgj", "\u{1F440}"]] as const;

export function SampleQuestion({ short }: { short?: boolean }) {
  return <>
    {short ? <Text variant="body-sm/semibold" color="text-strong">{t("nTI2mQ")}</Text> : <Heading level={3} variant="heading-sm/semibold">{t("g1OQtu")}</Heading>}
    <div className="obSamples">{sampleAnswers.slice(0, short ? 2 : 3).map(([label, title, mark], i) => <div key={title} className="obSample" data-on={!i}>
      <span role="img" aria-label={t(label)}>{mark}</span><Text variant="body-sm/medium" color="text-strong">{t(title)}</Text>
      {!i && <span className="obSampleCheck"><CheckmarkLargeIcon size="xs" /></span>}
    </div>)}</div>
    <Text variant={short ? "footnote/normal" : "body-xs/normal"}>{tx(short ? "hGwDPV" : "8XLD3r")}</Text>
  </>;
}

function SampleGuide({ guild }: { guild: Guild }) {
  const user = useCurrentUser();
  const member = useMember(guild.id, user?.id);
  const name = user ? displayName(user, member) : t("30mdIx");
  return <>
    <div className="obWelcome">
      {user && <Avatar size={48} aria-hidden src={displayAvatarURL(user, member, guild.id)} />}
      <div><Text variant="body-sm/semibold" color="text-strong">{name}</Text>{guild.owner_id === user?.id && <CrownIcon size="xxs" />}</div>
      <Text variant="body-md/medium">{t("hIWAft").split("[@username]").map((part, index) => <Fragment key={part}>
        {index > 0 && <Text tag="span" variant="body-md/semibold">@{name}</Text>}{part}
      </Fragment>)}</Text>
    </div>
    {([["47zu7B", "amoSN/"], ["EZfTKE", "/sYelW"]] as const).map(([title, detail]) => <div key={title} className="obTask">
      <span className="obTaskIcon"><TextIcon size="sm" /></span>
      <div><Text variant="body-md/semibold" color="text-strong">{t(title)}</Text><Text variant="body-xs/normal" color="text-muted">{t(detail)}</Text></div>
      <CircleCheckIcon size="md" secondaryColor="var(--white)" />
    </div>)}
  </>;
}

const sampleChannels = [["MXJozL", AnnouncementsIcon, true], ["Pkj0f6", TextIcon, true], ["imVD+u", TextIcon, false], ["Pj/Wpt", ForumIcon, true]] as const;

function SampleChannels() {
  return <div className="obSamples">{sampleChannels.map(([key, Icon, selected]) => <div key={key} className="obSample" data-on={selected}>
    <span className="obSampleChannel"><Icon size="xs" /><Text tag="span" variant="body-md/medium" color="text-strong">{t(key)}</Text></span>
    <span className="obSampleBox">{selected && <CheckmarkLargeIcon size="xs" />}</span>
  </div>)}</div>;
}

function Example({ title, body, children }: { title: MessageKey; body: MessageKey; children: ReactNode }) {
  return <div className="obExample"><div className="obExamplePreview">{children}</div><div className="obExampleText">
    <Heading level={3} variant="heading-sm/semibold">{t(title)}</Heading><Text variant="body-sm/normal">{t(body)}</Text>
  </div></div>;
}

export function OnboardingLanding({ guild, start }: { guild: Guild; start(): void }) {
  return <div className="obLanding">
    <div className="obIntroduction">
      <img alt="" width={288} height={192} src={proxied("https://cdn.discordapp.com/assets/content/c986e25b68c670ea6533709a908e2a6b35a8eaaa49e3e0a0dce08a8d9bf6ba35.svg")} />
      <div><Heading variant="heading-xl/semibold">{t("GnKOAx")}</Heading><Text variant="body-md/normal">{t("SJRFJj")}</Text></div>
      <Button onClick={start}>{t("RzWDqY")}</Button>
    </div>
    <FormDivider />
    <Testimonials />
    <FormDivider />
    <div className="obExamples">
      <Example title="Z7kqKZ" body="di3UC5"><SampleQuestion /></Example>
      <Example title="O4jYEh" body="l/l/Gw"><SampleGuide guild={guild} /></Example>
      <Example title="3T9aHG" body="dA7Cag"><SampleChannels /></Example>
    </div>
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
    <Text variant="body-sm/medium">{t("tCQ3H8", { number: steps.indexOf(page) + 1 })}</Text>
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

const statuses = {
  good: ["rPnzRf", "status-positive", CheckmarkLargeIcon], warning: ["yTa+di", "text-feedback-warning", CircleErrorIcon],
  required: ["EkokLy", "text-feedback-critical", CircleErrorIcon],
} as const;

function Entry({ title, description, started, status, icon: Icon, onClick, busy, children }: {
  title: MessageKey; description: ReactNode; started: boolean; status?: keyof typeof statuses | false; icon: ComponentType<IconProps>;
  busy: boolean; onClick(): void; children?: ReactNode;
}) {
  const [label, color, StatusIcon] = statuses[status || "good"];
  return <div className="obReviewRow">
    <span className="obReviewIcon"><Icon size="md" /></span>
    <div><Heading variant="heading-sm/semibold" level={3}>{t(title)}</Heading>
      <Text variant="body-xs/normal" color={status === "required" ? "text-feedback-critical" : "text-default"}>{description}</Text>
    </div>
    <div className="obReviewActions">
      {status && <Text variant="body-sm/medium" color={color} className="obReviewStatus"><StatusIcon size="xs" color="currentColor" />{t(label)}</Text>}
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
  const coverage = total ? covered / total : 1;
  const good = !completed && "good";
  return <div className="obOverview">
    {completed && <>
      <Heading variant="heading-lg/semibold">{t("mhxUsE")}</Heading>
      <Text variant="body-md/normal">{t("GtWdQH")}</Text>
      <Text className="obPromptLinks" variant="body-sm/medium" color="text-link" inert={busy}>
        <OnboardingExamples /><button className="obPromptLink" type="button" onClick={preview}>{t("6gsjdM")}</button>
        <OnboardingMode busy={busy} mode={value.mode} changeMode={changeMode} />
      </Text>
      <aside><Heading variant="heading-sm/semibold" level={3}>{t("WslWRL")}</Heading>
        <Text variant="body-sm/medium">{t("z9k21H")}</Text><Text variant="body-sm/medium">{t("t1Lele")}</Text></aside>
    </>}
    <section className="obReviewPanel">
      {completed ? <ToggleSetting title={t(value.enabled ? "MBdTCZ" : "Wslim+")} subtitle={t(value.enabled ? "LokpLi" : "nBIyJp")}
        value={value.enabled} onChange={toggle} disabled={busy} /> : <div className="obActivation">
        <div><Heading variant="heading-sm/semibold">{t("FcIcT8")}</Heading><Text variant="body-xs/normal">{t("ockHVS")}</Text></div>
        <div className="obReviewActions"><Button size="small" variant="secondary" disabled={busy} onClick={preview}>{t("6gsjdM")}</Button>
          <Button size="small" disabled={busy} onClick={toggle}>{t("Yz7hsB")}</Button></div>
      </div>}
      <Entry title={advanced ? "YZookV" : "4GSygh"} started={!!defaults || advanced} status={(!!defaults || advanced) && good} icon={TextIcon} busy={busy}
        description={t(advanced ? "nHwnLK" : "HxEwSv", { numDefaultChannels: defaults, numFromQuestions: fromQuestions })} onClick={() => edit("channels")} />
      {connections && <Entry title="oL60eW" started={!!count} status={!!count && good} icon={LinkIcon} busy={busy}
        description={count ? t("9swnQZ", { count }) : t("3d3Cd5")} onClick={() => edit("connections")} />}
      <Entry title={advanced ? "AGjtFv" : "dqCzoT"} started={!!value.prompts.length} status={!!value.prompts.length && (coverage < 0.85 ? "warning" : good)}
        icon={FriendsIcon} busy={busy} onClick={() => edit("questions")}
        description={tx("iuNisr", { numChannels: covered, numTotalChannels: total, channelsHook: (children, key) =>
          <span key={key} style={{ color: coverage > 0.85 ? "var(--text-strong)" : "var(--status-warning)" }}>{children}</span> })} />
      <Entry title="mRHqsj" started={hasGuide} status={hasGuide && (ready ? good : "required")} icon={SignPostIcon} busy={busy} onClick={() => edit("guide")}
        description={t(!ready ? "wXFbgZ" : hasGuide ? "GMOwOD" : "wHOoyE")}>
        {hasGuide && value.enabled && <Switch aria-label={t("mRHqsj")} checked={value.guide.enabled} disabled={busy || !ready} onChange={toggleGuide} />}
      </Entry>
    </section>
    {!completed && (guild.verification_level ?? 0) >= 4 && <div className="obRolesWarning"><CircleErrorIcon size="xs" /><Text variant="body-sm/medium" color="text-muted">{t("HVoKZ5")}</Text></div>}
  </div>;
}
