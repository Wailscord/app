import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Button, DiscoveryCoachmark, Text, Tooltip, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { PlayIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useCurrentUser } from "@/stores/user";
import { setting, useUserSetting } from "@/stores/userSettings";
import { showStatusError } from "@/views/guilds/AccountStatus";
import { recentTenure } from "@/views/nitroSubscription/tenure";
import { useUserProfile } from "../profileStore";
import { tenureArt } from "./tenureArt";
import "./tenureLevelUp.css";

const tip = DiscoveryContent.NITRO_TENURE_BADGE_LEVEL_UP;
const cooldown = 14 * 86_400_000;
const content = (name: string, type: "png" | "webm") => proxied(`https://cdn.discordapp.com/assets/content/${name}.${type}`);
const length = (months: number) => months < 12 ? t("erUSmA", { months }) : t("qOdyDe", { years: months / 12 });

function useRecentTenure() {
  const me = useCurrentUser();
  const { profile } = useUserProfile(me?.id ?? "", null, { type: "cached" });
  const level = me?.premium_type === 2 ? recentTenure(profile?.premium_since) : undefined;
  return level && { ...level, since: new Date(profile?.premium_since ?? "") };
}

export function TenureCoachmark({ target, open }: { target: RefObject<HTMLElement | null>; open(): void }) {
  const reduced = useReducedMotion();
  const level = useRecentTenure();
  const next = useUserSetting(() => Number(setting("userContent", "recurringDismissibleContentStates", String(tip), "lastDismissedAtMs") ?? 0) + cooldown);
  const shown = useDiscoveryContent(tip, !reduced && !!level && Date.now() >= next);
  if (!level) return null;
  const close = () => { void dismissDiscoveryContent(tip).catch(showStatusError); };
  const { ambient } = tenureArt[(level.previous ?? level.current).months];
  return <DiscoveryCoachmark shown={shown} target={target} position="top" graphicSize="lg" title={t("VoDxsV")}
    body={t("ewkaVR", { timeMilestone: length(level.current.months).toLocaleLowerCase() })} graphic={<img src={content(ambient, "png")} alt="" />}
    onClose={close} actions={<Button onClick={() => { close(); open(); }}>{t("RzWDqY")}</Button>} />;
}

export function TenureLevelUp({ onClose }: { onClose(): void }) {
  const [level] = useState(useRecentTenure());
  const reduced = useReducedMotion();
  const video = useRef<HTMLVideoElement>(null);
  const [stage, setStage] = useState<"loading" | "ready" | "playing" | "ended">("loading");
  const delay = level?.previous ? 700 : 0;
  const play = useCallback(() => {
    const element = video.current;
    if (!element) return;
    element.currentTime = 0;
    setStage("ready");
    return setTimeout(() => { setStage("playing"); void element.play().catch(() => setStage("ended")); }, delay);
  }, [delay]);
  const loaded = stage !== "loading";
  useEffect(() => {
    if (!loaded) return;
    const timer = play();
    return () => clearTimeout(timer);
  }, [loaded, play]);
  if (!level || reduced) return null;
  const theme = document.documentElement.classList.contains("theme-light") ? "light" : "dark";
  const { colors, video: source } = tenureArt[level.current.months][theme];
  const style = { "--new-badge": `linear-gradient(to right, ${colors})`,
    "--old-badge": level.previous && `linear-gradient(to right, ${tenureArt[level.previous.months][theme].colors})` } as CSSProperties;
  return <div className={cx("tenureLevelUp", theme === "light" && "tenureLevelUpLight")} data-stage={stage} style={style}>
    <Tooltip text={t("cpT0Cq")}><Button className="tenureLevelUpClose" variant="secondary" size="small" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={onClose} /></Tooltip>
    <video ref={video} src={content(source, "webm")} muted playsInline preload="auto" onLoadedData={() => setStage("ready")} onEnded={() => setStage("ended")} />
    <div className="tenureLevelUpText">
      {level.previous && <Text variant="display-sm" color="none" className="tenureLevelUpOld">{t(level.previous.name)}</Text>}
      <Text variant="display-sm" color="none" className="tenureLevelUpNew">{t(level.current.name)}</Text>
      <Text variant="body-xs/medium" className="tenureLevelUpSince">{t("f/OGgM", { timeFrame: length(level.current.months), date: level.since })}</Text>
      {stage === "ended" && <Tooltip text={t("hsvh0i")}><Button className="tenureLevelUpReplay" variant="secondary" size="small" icon={PlayIcon} aria-label={t("hsvh0i")} onClick={() => void play()} /></Tooltip>}
    </div>
  </div>;
}
