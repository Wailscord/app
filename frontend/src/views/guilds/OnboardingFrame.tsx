import { useEffect, useState, type ReactNode, type Ref } from "react";
import { Anchor, Button, Heading, Spinner, Text, Tooltip } from "@/components/common";
import { RiveArtwork } from "@/components/common/RiveArtwork";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ArrowLargeLeftIcon, ArrowLargeRightIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { guildIconURL, guildSplashURL } from "@/utils/cdn";
import { guildAcronym } from "./ordering";
import "./guildOnboarding.css";

const GRADIENT = "https://cdn.discordapp.com/assets/content/5ff46e6a38cbffb1450e062ca9e8dcabf8452f6890907b70dc0489fb3ec489de.riv";

function Gradient() {
  const reduced = useReducedMotion();
  return <div className="guildWelcomeGradient" aria-hidden>
    <div className="guildWelcomeSpheres"><i /><i /><i /><i /></div>
    <RiveArtwork src={GRADIENT} artboard="Artboard" stateMachine="stateMachine" reducedMotion={reduced} fit="cover" decorative />
  </div>;
}

async function averageColor(src: string, signal: AbortSignal) {
  const response = await fetch(proxied(src) ?? src, { signal });
  const pixel = await createImageBitmap(await response.blob(), { resizeWidth: 1, resizeHeight: 1, resizeQuality: "high" });
  const context = new OffscreenCanvas(1, 1).getContext("2d");
  if (!context) return;
  context.drawImage(pixel, 0, 0);
  pixel.close();
  return context.getImageData(0, 0, 1, 1).data.slice(0, 3).join(" ");
}

function useSplashTint(src: string | null | undefined) {
  const [tint, setTint] = useState<string>();
  useEffect(() => {
    setTint(undefined);
    if (!src) return;
    const controller = new AbortController();
    averageColor(src, controller.signal).then((color) => { if (!controller.signal.aborted) setTint(color); }, () => undefined);
    return () => controller.abort();
  }, [src]);
  return tint && { background: `linear-gradient(180deg, rgb(${tint} / .16) 0%, rgb(${tint}) 100%)` };
}

export function OnboardingFrame({ guild, children }: { guild: Guild; children: ReactNode }) {
  const splash = guildSplashURL(guild);
  const tint = useSplashTint(splash);
  return <div className="guildWelcome" data-splash={!!splash}>
    {splash ? <><img className="guildWelcomeSplash" src={splash} alt="" />{tint && <div className="guildWelcomeShade" style={tint} />}<div className="guildWelcomeShade guildWelcomeVeil" /></> : <Gradient />}
    {children}
  </div>;
}

export function OnboardingCover({ guild, ready, duration = 3000, onStart }: { guild: Guild; ready: boolean; duration?: number; onStart(): void }) {
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(onStart, duration);
    return () => clearTimeout(timer);
  }, [ready, duration, onStart]);
  return <>
    <div className="guildWelcomeCover guildWelcomeEnter">
      {guild.icon ? <img alt="" src={guildIconURL(guild, 256)} /> : <div className="guildWelcomeInitials">{guildAcronym(guild.name)}</div>}
      <div>
        <Text className="guildWelcomeTitle" variant="body-lg/normal" color="text-overlay-light">{tx("j59F/c", { guildName: guild.name })}</Text>
        {ready ? <Heading variant="heading-xxl/medium" color="text-overlay-light">{t("Alcl/e")}</Heading> : <Spinner />}
      </div>
    </div>
    <Text className="guildWelcomePrivacy" variant="heading-xs/medium" color="text-default">{tx("kI6UoD", { privacyLink: "https://discord.com/privacy",
      $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</Text>
  </>;
}

export function OnboardingFailure({ title, message, action, onAction }: { title: string; message: string; action: string; onAction(): void }) {
  return <div className="guildWelcomeCover">
    <Heading variant="heading-xl/semibold" color="text-overlay-light">{title}</Heading>
    <Text color="text-overlay-light" role="alert">{message}</Text>
    <Button onClick={onAction}>{action}</Button>
  </div>;
}

interface PageProps {
  children: ReactNode;
  entering: boolean;
  busy: boolean;
  shaded?: boolean;
  scroller?: Ref<HTMLDivElement>;
  error?: ReactNode;
  help?: ReactNode;
  back?: () => void;
  next: { action: "finish" | "next" | "skip"; disabled: boolean; hint?: string; run(): void };
}

const labels = { finish: "8SuVoE", next: "PDTjLN", skip: "5Wxrcd" } as const;

export function OnboardingPage({ children, entering, busy, shaded, scroller, error, help, back, next }: PageProps) {
  const { action, disabled, hint, run } = next;
  const advance = <Button disabled={disabled} submitting={busy} variant={action === "skip" ? "secondary" : "brand"} onClick={run}
    icon={action === "finish" ? undefined : ArrowLargeRightIcon} iconPosition="end">{t(labels[action])}{action === "finish" && " \u{1F389}"}</Button>;
  return <section className={entering ? "guildWelcomePrompt guildWelcomeEnter" : "guildWelcomePrompt"} aria-labelledby="welcome-title" aria-busy={busy}>
    <div ref={scroller} className="guildWelcomeScroll scroller-base scroller-thin">{children}</div>
    {shaded && <div className="guildWelcomeFade" />}
    {error && <div role="alert" className="guildWelcomeError">{error}</div>}
    <footer>
      <div>{back && <Button disabled={busy} variant="secondary" icon={ArrowLargeLeftIcon} onClick={back}>{t("13/7kX")}</Button>}</div>
      <div>
        <Text className="guildWelcomeHelp" variant="body-xs/normal" color="text-muted">{help}</Text>
        {hint ? <Tooltip text={hint}><span>{advance}</span></Tooltip> : advance}
      </div>
    </footer>
  </section>;
}
