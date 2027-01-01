import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { ChevronSmallLeftIcon, CircleErrorIcon, CircleQuestionIcon, GameControllerIcon, MoreHorizontalIcon, PlayIcon, RefreshIcon, RetryIcon, ScreenIcon } from "@/icons";
import { setting } from "@/stores";
import { useLurkingStore } from "@/stores/lurking";
import { fetchBarQuest, selectQuestPlatform, useQuestStore } from "@/stores/quests";
import { surveyAction } from "@/stores/surveys";
import { navigate } from "@/router";
import { fireConfettiFrom } from "@/views/party/confetti";
import { openSettings } from "@/views/settings/store";
import { connectConsole, hintProvider, reconnectKey, useConsoleQuest } from "./console";
import { chooseConsole } from "./ConsoleChoice";
import { questAsset, questDefaultTask, questProgress, type Quest } from "./data";
import { QuestSteps, openDisclosure } from "./dialogs";
import { QuestInstruction, barHeading, barProgress, percent, shortDate } from "./instructions";
import { InGameSteps, useQuestLink } from "./TaskModals";
import { OrbMultiplier, ProgressRing, QuestBranding, QuestHeroArt, QuestRewardTile } from "./QuestParts";
import { isProgressing } from "./QuestPanels";
import { QuestCTA } from "./QuestCTA";
import { QuestMenu } from "./QuestMenu";
import { openSponsor, sponsorLabel } from "./SplitModal";
import { openVideoQuest } from "./VideoDialog";
import { QuestContent, hasTask, isDismissedFrom, isExpiredState, isInGameQuest, isMultiGameQuest, isPlayQuest, isVideoQuest, orbMultiplier, questPlatform, questPlatforms, questState } from "./state";
import "./questSurfaces.css";

const surface = QuestContent.Bar, REFRESH_MS = 30_000;

export function barVisible(quest: Quest | undefined, eligible: boolean): quest is Quest {
  return !!quest && eligible && !quest.user_status?.claimed_at && !isExpiredState(questState(quest)) && !isDismissedFrom(quest, surface);
}

function useBarQuest(): Quest | null {
  const ready = useLurkingStore((state) => state.connected && !!state.sessionId ? state.generation : null);
  useEffect(() => {
    if (ready == null) return;
    const refresh = () => { if (document.hasFocus()) void fetchBarQuest().catch(() => undefined); };
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    window.addEventListener("focus", refresh);
    return () => { clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [ready]);
  return currentQuest(useQuestStore());
}

export function useQuestBarEmpty() {
  const state = useQuestStore();
  return state.bar != null && !currentQuest(state);
}

function currentQuest(state: ReturnType<typeof useQuestStore.getState>): Quest | null {
  const quest = state.quests.get(state.bar?.questId ?? "");
  return barVisible(quest, state.eligible.has(quest?.id ?? "")) && (quest.user_status?.enrolled_at || state.enrollmentBlockedUntil == null) ? quest : null;
}

function AcceptedHeader({ quest }: { quest: Quest }) {
  return <div className="quest-bar-accepted"><Text variant="footnote/medium">{t("pX+fmn", { expirationDate: shortDate(quest.config.expires_at) })}</Text>
    <QuestMenu quest={quest} surface={surface} disclosure={false}><Button variant="icon-only" size="tiny" icon={MoreHorizontalIcon} aria-label={t("DEoVWZ")} /></QuestMenu></div>;
}
function Progress({ quest, expanded }: { quest: Quest; expanded: boolean }) {
  const { linked } = useQuestLink(quest), chosen = useQuestStore((state) => state.platforms.get(quest.id)), task = questDefaultTask(quest), ratio = task ? questProgress(quest, task) : 0;
  const instructions = expanded && !quest.user_status?.completed_at;
  return <div className="quest-bar-progress"><ProgressRing ratio={ratio} size={42} text={percent(ratio)}><QuestRewardTile quest={quest} size={30} playing={false} /></ProgressRing>
    <div><Text variant="body-sm/semibold" color="text-strong">{barHeading(quest, linked, chosen)}</Text>
      <Text variant="body-xs/normal" color="text-subtle">{instructions ? <QuestInstruction quest={quest} disconnected={linked === false} /> : barProgress(quest, linked, isProgressing(quest))}</Text></div></div>;
}

function Launches({ quest, api }: { quest: Quest; api: ReturnType<typeof useConsoleQuest> }) {
  const { hints, starting, start, howTo, accounts } = api, gameTitle = quest.config.messages.game_title, multi = isMultiGameQuest(quest), failed = hints.length > 0;
  const name = (id?: string) => accounts?.find((account) => account.id === id)?.name ?? "";
  return <div className="quest-bar-launches" aria-busy={starting}>
    <header><CircleErrorIcon size="xs" color={failed ? "var(--text-feedback-critical)" : "var(--text-feedback-warning)"} aria-hidden />
      <Text variant="body-xs/medium">{t(failed ? multi ? "N33EuL" : "28Ql27" : multi ? "YstzGO" : "gX0Qcx", { gameTitle })}</Text>
      <Button variant="icon-only" size="tiny" icon={RefreshIcon} aria-label={t("nPThNb")} disabled={starting} onClick={() => void start()} /></header>
    {failed ? <>{hints.map((hint, index) => <Text key={index} role="status" variant="body-xs/normal" color="text-muted">{hint.type === "expired_credential"
      ? tx(reconnectKey(hint), { account_name: name(hint.connected_account_id), onClick: "", $link: (text, key) => <button key={key} className="anchor anchorUnderlineOnHover" onClick={() => void connectConsole(hintProvider(hint))}>{text}</button> }) : hint.message}</Text>)}
      <Text variant="body-xs/normal" color="text-muted">{howTo}</Text></>
      : <Text variant="footnote/normal" color="text-muted">{t(multi ? "bUyEZZ" : "GXqvC1", { gameTitle })}</Text>}
  </div>;
}
function ConsoleSteps({ quest }: { quest: Quest }) {
  const api = useConsoleQuest(quest), { linked, running } = api, done = !!quest.user_status?.completed_at, connected = api.supported.some((provider) => linked.has(provider));
  return <QuestSteps heading={t("UPWlJu")} steps={[
    { done: connected || running || done, content: <>{t("EJFSvD")}{linked.size > 0 && <button className="anchor anchorUnderlineOnHover" onClick={() => openSettings("connections")}>{t("qiS+xj")}</button>}</> },
    { done: running || done, content: isMultiGameQuest(quest) ? t("5tXqFe") : t("+8JB6Y", { gameTitle: quest.config.messages.game_title }) },
    { done, content: t("HhfrYS", { numMinutes: Math.ceil((questDefaultTask(quest)?.target ?? 0) / 60) }) },
  ]}>{connected && !running && !done && <Launches quest={quest} api={api} />}</QuestSteps>;
}
function PlatformBody({ quest }: { quest: Quest }) {
  const chosen = useQuestStore((state) => state.platforms.get(quest.id)), platform = questPlatform(quest, chosen), { linked } = useQuestLink(quest);
  if (platform === "SELECT") return <div className="quest-bar-platforms">
    <Button fullWidth size="small" variant="secondary" icon={ScreenIcon} iconPosition="end" onClick={() => selectQuestPlatform(quest.id, "DESKTOP")}>{t("QXc01+")}</Button>
    <Button fullWidth size="small" variant="secondary" icon={GameControllerIcon} iconPosition="end" onClick={() => selectQuestPlatform(quest.id, "CONSOLE")}>{t("8lAfuB")}</Button></div>;
  if (platform === "CONSOLE") return <ConsoleSteps quest={quest} />;
  if (isInGameQuest(quest)) return linked ? <InGameSteps quest={quest} linked /> : null;
  return hasTask(quest, "STREAM_ON_DESKTOP") && !hasTask(quest, "PLAY_ON_DESKTOP") && !isProgressing(quest) ? <div className="quest-steps">
    <Text variant="heading-xs/medium"><CircleErrorIcon size="xs" color="var(--text-feedback-warning)" aria-hidden /> {t("JPihZA")}</Text><Text variant="body-xs/normal" color="text-muted">{t("MFGxFM")}</Text></div> : null;
}
function BarAction({ quest }: { quest: Quest }) {
  const chosen = useQuestStore((state) => state.platforms.get(quest.id)), platform = questPlatform(quest, chosen), { supported, accounts, linked, running } = useConsoleQuest(quest);
  const state = questState(quest);
  if (state === "completed" || !isPlayQuest(quest) || isInGameQuest(quest)) return <QuestCTA quest={quest} place="bar" />;
  if (platform === "SELECT") return null;
  const connect = platform === "CONSOLE" && accounts != null && !linked.size && !running && state === "enrolled";
  if (connect) return <Button fullWidth size="small" onClick={() => chooseConsole(supported)}>{t("csptqV")}</Button>;
  if (state === "incomplete" || running) return null;
  if (isMultiGameQuest(quest)) return <QuestCTA quest={quest} place="bar" />;
  return <Button fullWidth size="small" onClick={() => openSponsor(quest)}>{sponsorLabel(quest)}</Button>;
}
function VideoPreview({ quest }: { quest: Quest }) {
  const poster = questAsset(quest.id, quest.config.task_config_v2?.tasks.WATCH_VIDEO?.assets?.video?.thumbnail), Icon = quest.user_status?.completed_at ? RetryIcon : PlayIcon;
  return <button className="quest-bar-video wc-focus-ring" aria-label={t("RscU7I")} onClick={() => openVideoQuest(quest, surface)}>{poster && <img src={poster} alt="" />}<span><Icon size="sm" color="white" /></span></button>;
}

function Offer({ quest, expanded }: { quest: Quest; expanded: boolean }) {
  return <>
    <div className="quest-bar-art"><QuestHeroArt quest={quest} playing={expanded} bar /></div>
    <header className="quest-bar-offer">
      <button className="quest-bar-reward wc-focus-ring" onClick={() => navigate(`/quest-home#${quest.id}`)}>
        <QuestRewardTile quest={quest} size={expanded ? 64 : 48} playing={expanded} />
        <span className="body-xs/normal">{tx("DYAleT", { $p: (children, key) => <span key={key}>{children}</span> })}</span></button>
      <div><button className="wc-focus-ring" aria-label={sponsorLabel(quest)} onClick={() => openSponsor(quest)}><QuestBranding quest={quest} /></button>
        {!expanded && <span className="quest-bar-cta"><Text variant="body-xs/medium" color="text-overlay-light" lineClamp={1}>{t("3mgEQf")}</Text></span>}</div>
      <button className="quest-bar-promoted wc-focus-ring" onClick={() => openDisclosure(quest, surface)}><Text tag="span" variant="body-xs/normal" color="text-overlay-light">{t("o6FLcF")}</Text><CircleQuestionIcon size="xxs" color="white" aria-hidden /></button>
      <QuestMenu quest={quest} surface={surface}><button className="wc-focus-ring" aria-label={t("DEoVWZ")}><MoreHorizontalIcon size="xs" color="white" /></button></QuestMenu>
    </header>
    {expanded && <div className="quest-bar-details"><Text variant="heading-sm/medium" color="text-strong">{t("EQa7os", { questName: quest.config.messages.quest_name })}</Text>
      <Text variant="body-xs/normal"><QuestInstruction quest={quest} /></Text>{orbMultiplier(quest) != null && <OrbMultiplier quest={quest} />}
      <QuestCTA quest={quest} place="bar" /></div>}
  </>;
}
function Accepted({ quest, expanded }: { quest: Quest; expanded: boolean }) {
  const done = !!quest.user_status?.completed_at, untouched = questState(quest) === "enrolled" && !isProgressing(quest), platforms = questPlatforms(quest);
  const chosen = useQuestStore((state) => state.platforms.get(quest.id));
  return <div className="quest-bar-body">
    {(expanded || done) && <AcceptedHeader quest={quest} />}
    <Progress quest={quest} expanded={expanded} />
    {expanded && !done && (isVideoQuest(quest) ? <VideoPreview quest={quest} /> : isPlayQuest(quest) && <PlatformBody quest={quest} />)}
    {(expanded || done) && <div className="quest-bar-footer">
      {!done && untouched && platforms.length > 1 && questPlatform(quest, chosen) !== "SELECT" && <Button size="small" variant="secondary" icon={ChevronSmallLeftIcon} aria-label={t("13/7kX")} onClick={() => selectQuestPlatform(quest.id, null)} />}
      <BarAction quest={quest} /></div>}
  </div>;
}

const sparkles = { count: 100, sprite: "b909790cf1d80597", color: "#51BC9D", sizes: [4, 8], velocity: { x: [-20, 20], y: [-20, 20] } } as const;
function useCelebration(done: boolean, hovered: boolean) {
  const bar = useRef<HTMLElement>(null), [glow, setGlow] = useState(0);
  const celebrate = useEffectEvent(() => {
    if (!done) return;
    setGlow((count) => count + 1);
    fireConfettiFrom(bar.current?.querySelector(".quest-bar-progress"), sparkles);
  });
  useEffect(celebrate, [done]);
  useEffect(() => { if (hovered) celebrate(); }, [hovered]);
  useEffect(() => {
    const returned = () => window.setTimeout(celebrate, 200);
    window.addEventListener("focus", returned);
    return () => window.removeEventListener("focus", returned);
  }, []);
  return { bar, glow };
}

function useOfferSeen(quest: Quest | null) {
  const id = quest && !quest.user_status?.enrolled_at ? quest.id : null;
  useEffect(() => {
    if (!id) return;
    const timer = window.setInterval(() => {
      if (!document.hasFocus()) return;
      clearInterval(timer);
      surveyAction(setting("privacy", "dropsOptedOut") === true ? "ad_impression_quest_bar_opt_out" : "ad_impression_quest_bar_opt_in", { quest_id: id });
    }, 1000);
    return () => clearInterval(timer);
  }, [id]);
}

export function QuestBar() {
  const quest = useBarQuest(), [hovered, setHovered] = useState(false), [focused, setFocused] = useState(false);
  const { bar, glow } = useCelebration(!!quest?.user_status?.completed_at, hovered);
  useOfferSeen(quest);
  if (!quest) return null;
  const enrolled = !!quest.user_status?.enrolled_at, expanded = hovered || focused;
  return <section ref={bar} className="quest-bar" data-expanded={expanded} data-enrolled={enrolled} data-completed={!!quest.user_status?.completed_at} aria-label={t("EQa7os", { questName: quest.config.messages.quest_name })}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocus={(event) => { if (event.target.matches(":focus-visible")) setFocused(true); }}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    {glow > 0 && <span key={glow} className="quest-bar-glow" aria-hidden />}
    <div className="quest-bar-surface">{enrolled ? <Accepted quest={quest} expanded={expanded} /> : <Offer quest={quest} expanded={expanded} />}</div>
  </section>;
}
