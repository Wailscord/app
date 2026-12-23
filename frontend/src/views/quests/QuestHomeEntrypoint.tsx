import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, DiscoveryCoachmark, NewBadge, Text, Tooltip, cx, springEasing } from "@/components/common";
import { RiveArtwork } from "@/components/common/RiveArtwork";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { QuestsIcon } from "@/icons";
import { t } from "@/i18n";
import { navigate } from "@/router";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { fetchQuestHero, fetchQuests, getActiveQuestHero, markQuestHeroSeen, useQuestStore } from "@/stores/quests";
import { useCurrentUser } from "@/stores/user";
import { useDiscoveryVisibility } from "@/views/discovery";
import { privateTabLink } from "@/views/guilds/privateTabLink";
import { settingError } from "@/views/settings/prefs";
import { questAsset, questHeroHasEntrypoint } from "./data";
import "./questEntrypoint.css";

const presets = [null, "blurple", "bright-blue", "copper", "teal", "forest-green", "crimson", "golden", "mint", "burnt-orange", "magenta", "indigo", "violet", "lemon-drop", "silver"] as const;
const shineTiming = springEasing({ mass: 1, tension: 170, friction: 38, clamp: true });
const glowTiming = springEasing({ mass: 1, tension: 240, friction: 12, clamp: true });
const shineStart = "translateX(0px) translateY(-50%) rotate(45deg)";
const shineEnd = "translateX(calc(var(--quest-entry-width) + 340px)) translateY(-50%) rotate(45deg)";
function dismissOnboarding() { void dismissDiscoveryContent(DiscoveryContent.QUEST_HOME_ENTRYPOINT_ONBOARDING).catch(settingError); }

function useEntrypointMotion(onboarding: boolean, reduced: boolean) {
  const row = useRef<HTMLLIElement>(null), content = useRef<HTMLDivElement>(null), shine = useRef<HTMLDivElement>(null), glow = useRef<HTMLDivElement>(null);
  const shineAnimation = useRef<Animation | undefined>(undefined), glowAnimation = useRef<Animation | undefined>(undefined), active = useRef(false);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = row.current, layout = content.current;
    if (!element || !layout) return;
    element.style.setProperty("--quest-entry-width", `${element.getBoundingClientRect().width}px`);
    setWidth(layout.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => { for (const entry of entries) {
      if (entry.target === element) element.style.setProperty("--quest-entry-width", `${entry.contentRect.width}px`);
      else setWidth(entry.contentRect.width);
    } });
    observer.observe(element); observer.observe(layout);
    return () => observer.disconnect();
  }, []);
  const cancel = useCallback(() => { shineAnimation.current?.cancel(); glowAnimation.current?.cancel(); shineAnimation.current = glowAnimation.current = undefined; }, []);
  useEffect(() => cancel, [cancel]);
  useEffect(() => { if (!onboarding) { cancel(); active.current = false; } }, [onboarding, cancel]);
  const highlight = useCallback((next: boolean, shineDelay = 0, glowDelay = 200) => {
    const sweep = shine.current, light = glow.current;
    if (!sweep || !light) return;
    if (active.current === next) {
      const animation = shineAnimation.current, time = animation?.currentTime;
      if (!next || shineDelay !== 0 || !animation || typeof time !== "number" || time >= Number(animation.effect?.getTiming().delay ?? 0)) return;
    }
    active.current = next;
    const opacity = getComputedStyle(light).opacity, transform = getComputedStyle(sweep).transform;
    cancel();
    if (reduced) { sweep.style.transform = next ? shineEnd : shineStart; light.style.opacity = next ? "0.5" : "0"; return; }
    if (next) shineAnimation.current = sweep.animate([{ transform }, { transform: shineEnd }], { ...shineTiming, delay: shineDelay, fill: "forwards" });
    else sweep.style.transform = shineStart;
    glowAnimation.current = light.animate([{ opacity }, { opacity: next ? "0.5" : "0" }], { ...glowTiming, delay: next ? glowDelay : 0, fill: "forwards" });
  }, [reduced, cancel]);
  useEffect(() => { if (reduced) { cancel(); if (shine.current) shine.current.style.transform = active.current ? shineEnd : shineStart; if (glow.current) glow.current.style.opacity = active.current ? "0.5" : "0"; } }, [reduced, cancel]);
  const hover = useCallback(() => highlight(true), [highlight]), leave = useCallback(() => highlight(false), [highlight]);
  const onboard = useCallback(() => highlight(true, 500, 700), [highlight]);
  return { row, content, shine, glow, width, hover, leave, onboard };
}

export function QuestHomeEntrypoint({ selected }: { selected: boolean }) {
  const user = useCurrentUser(), session = useLurkingStore(), quiet = useDiscoveryVisibility();
  const hasQuests = useQuestStore((state) => state.quests.size > 0), cachedHero = useQuestStore((state) => state.hero), seen = useQuestStore((state) => state.heroSeenId);
  const bucket = useExperimentBucket("2026-11-quest-home-hero-shared-ad-refresh"), sharedRefresh = bucket >= 2 && bucket <= 9;
  const reduced = useReducedMotion(), [clock, setClock] = useState(Date.now());
  const hero = cachedHero ? getActiveQuestHero(clock) : null, promoted = questHeroHasEntrypoint(hero), entry = promoted ? hero?.quest_home_entrypoint : undefined;
  const dismissed = useDiscoveryContentDismissed(DiscoveryContent.QUEST_HOME_ENTRYPOINT_ONBOARDING);
  const onboarding = !promoted && hasQuests && !dismissed;
  const coachmark = useDiscoveryContent(DiscoveryContent.QUEST_HOME_ENTRYPOINT_ONBOARDING, quiet && !promoted && hasQuests && !!user);
  const motion = useEntrypointMotion(onboarding, reduced), anchor = useRef<HTMLAnchorElement>(null);
  const preset = entry?.gradient_preset == null ? null : presets[entry.gradient_preset];
  const preview = hero != null && new URLSearchParams(globalThis.location?.search ?? "").get("ad_creative_ids")?.includes(hero.id) === true;
  const heroBadge = promoted && hero != null && (preview || seen !== hero.id);
  useEffect(() => {
    if (!user || !session.connected || !session.sessionId) return;
    void fetchQuests().catch(() => undefined); void fetchQuestHero().catch(() => undefined);
    const refresh = () => { if (sharedRefresh) void fetchQuestHero().catch(() => undefined); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [user?.id, session.generation, session.connected, sharedRefresh]);
  useEffect(() => {
    if (!cachedHero && !sharedRefresh) return;
    const timer = window.setInterval(() => { setClock(Date.now()); if (sharedRefresh && session.connected) void fetchQuestHero().catch(() => undefined); }, 30_000);
    return () => window.clearInterval(timer);
  }, [cachedHero, sharedRefresh, session.connected]);
  const open = () => { if (heroBadge && hero && !preview) markQuestHeroSeen(hero.id); navigate("/quest-home"); };
  const row = <li ref={motion.row} className={cx("dm_channel questHomeEntry", (onboarding || !!preset) && "questHomeEntryGradient", onboarding && "questHomeEntryOnboarding", promoted && "questHomeEntryPromoted")}
    onMouseEnter={motion.hover} onMouseLeave={motion.leave} onFocus={motion.hover} onBlur={motion.leave}>
    <div className={cx("dm_interactive", selected && "dm_interactiveSelected")}>
      {preset && <RiveArtwork src="https://cdn.discordapp.com/assets/content/068d7e953bf2dd5c6e2e63bb703245f76c75d991e7f3d14d3216f6e8175d7c79.riv" artboard="Tab Gradient Dawn" stateMachine="State Machine 1" fit="cover" eventTarget={motion.row} reducedMotion={reduced} decorative className="questHomeEntryHoverGradient" dataBinding={{ Color_GradientCenter: { color: `var(--quest-home-tab-gradient-${preset}-center)` }, Color_InnerRing: { color: `var(--quest-home-tab-gradient-${preset}-inner)` }, Color_OuterRing: { color: `var(--quest-home-tab-gradient-${preset}-outer)` }, NitroVFX: false, DimmerWidth: motion.width + 32 }} />}
      <a ref={anchor} className={cx("dm_link dm_linkButton", promoted && "questHomeEntryHeroLink")} href="/quest-home" aria-current={selected ? "page" : undefined}
        {...privateTabLink} onClick={(event) => { event.preventDefault(); open(); }}>
        <div ref={motion.content} className="dmtext_layout dm_avatarWithText"><div className="dmtext_avatar"><QuestsIcon size="refresh_sm" className="dm_linkButtonIcon" /></div><div className="dmtext_content"><div className="dmtext_name">{t("JALI2K")}</div></div>{(onboarding || heroBadge) && <span className="questHomeEntryBadge"><NewBadge expressive={promoted} /></span>}</div>
        {entry?.image && hero && <img className="questHomeEntryBackground" src={questAsset(hero.id, entry.image)} alt="" />}
      </a>
      {onboarding && <><div ref={motion.shine} className="questHomeEntryShine" /><div ref={motion.glow} className="questHomeEntryGlow" /></>}
    </div>
  </li>;
  const tooltip = entry?.tooltip_title != null && hero ? <Tooltip position="right" labelChild={false} tooltipClassName="questHomeEntryTooltip" text={<div className={cx("questHomeEntryRichTooltip", !entry.tooltip_image && "questHomeEntryRichTooltipNoAsset")}>{entry.tooltip_image && <div className="questHomeEntryTooltipAsset"><img src={questAsset(hero.id, entry.tooltip_image)} alt="" /></div>}<div className="questHomeEntryTooltipText">{entry.tooltip_title && <Text variant="body-sm/medium">{entry.tooltip_title}</Text>}<Text variant="body-sm/normal" color={entry.tooltip_title ? "text-subtle" : "text-default"}>{entry.tooltip_subtitle ?? ""}</Text></div></div>}>{row}</Tooltip> : row;
  return <>{tooltip}<DiscoveryCoachmark shown={coachmark} target={anchor} title={t("EDDchq")} body={t("o4NGXc")} gradient="purple" graphicSize="lg" onRender={motion.onboard} onClose={dismissOnboarding}
    graphic={<img src="https://cdn.discordapp.com/assets/content/ef081d5f86c6c1d63f7f026517c0226c59bba2618b3d65a7ce91dc10019b35ad.svg" alt="" />} actions={<Button variant="brand" onClick={open}>{t("facYnD")}</Button>} /></>;
}
