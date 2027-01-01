import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Anchor, Layer, Spinner, Tooltip, useEscapeLayer, useFocusLock } from "@/components/common";
import { useModalPresence } from "@/components/common/Modal";
import { RiveArtwork } from "@/components/common/RiveArtwork";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { usePhone } from "@/platform/phone";
import { t, tx } from "@/i18n";
import { ArrowSmallLeftIcon, ArrowSmallRightIcon, CalendarIcon, ChatIcon, EmojiSlightlySmilingFaceIcon, ExperimentalCheckpointIcon,
  FriendsIcon, GameControllerIcon, MicrophoneIcon, PaintPaletteIcon, PlayIcon, RetryIcon, ServerIcon, ShareIcon, XSmallIcon } from "@/icons";
import { AppService, isMock, proxied } from "@/platform/native";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import type { CheckpointSession } from "./access";
import { cardPalette, cardTheme } from "./card";
import { tour } from "./flow";
import { enter, remember, resume } from "./progress";
import { sceneStage } from "./sceneState";
import { useCheckpointSound } from "./Sound";
import { StatsSlide } from "./StatsSlide";
import { TraitEditor } from "./TraitEditor";
import { allowedTrait, blockedTrait, initialCharacter } from "./traits";
import { Summary, ShareCards, SidekickComposer } from "./Summary";
import type { Character, Recap, Trait } from "./types";
import "./viewer.css";

const Scene = lazy(async () => ({ default: (await import("./Scene")).Scene }));
const BEAM_MS = 750, EXIT_LIMIT = 2000;
const intro = "https://cdn.discordapp.com/assets/content/b938a7ed497f825ee131572ca37f34e5c674b47edec8a88661d2a7d380966f1c.riv";
const binding = { iconColor: { color: "#34E2F1" } };
const background = "https://cdn.discordapp.com/assets/content/a7a4300630ed2733eca4a8bb584c3086a66063d78e2f829faf465d96ff388a93.webm";
const chapters = {
  voice: [MicrophoneIcon, "K3lovD"], messages: [ChatIcon, "OIgYlQ"], servers: [ServerIcon, "7hB4kg"],
  emoji: [EmojiSlightlySmilingFaceIcon, "sMOuuS"], games: [GameControllerIcon, "URyqtP"], game_time: [CalendarIcon, "y2Y1DD"],
  friends: [FriendsIcon, "TdEu5X"], finalize: [PaintPaletteIcon, "gmMD2I"], summary: [ExperimentalCheckpointIcon, "y4M1na"],
} as const;
const warnings = { face: "4IdR/H", outfit: "NuujPd", hat: "o1Zign", shoes: "sTG4TS", wearable: "C0CzoH", aura: "+9TbTS", base: "AEDeza" } as const;

function Home({ name, reduced, start }: { name: string; reduced: boolean; start(): void }) {
  return <div className="cp-home">
    <div className="cp-hero">
      <div><h1 className="display-lg">{t("CdU/PF")}</h1><p className="heading-xxl/medium">{t("xhZ23b", { username: name })}</p></div>
      <div className="cp-symbol">
        {!isMock && <RiveArtwork src={intro} artboard="Entry" stateMachine="State Machine 1" decorative reducedMotion={reduced} dataBinding={binding} />}
      </div>
    </div>
    <button type="button" className="cp-button cp-cta cp-start" onClick={start}><PlayIcon size="refresh_sm" />{t("I0v0Qv")}</button>
    <div className="cp-credit body-sm/medium"><span>{tx("hcNhyq", { learnMoreHook: (children, key) =>
      <Anchor key={key} href="https://support.discord.com/hc/articles/36415877391511">{children}</Anchor> })}</span>
      <span>{t("g476ZL", { name: "Exyl" })}</span></div>
  </div>;
}

interface ViewerProps { data: Recap; session: CheckpointSession; close(): void }

function useSceneExit(reduced: boolean, sound: () => void) {
  const [scene, setScene] = useState(false);
  const [exiting, setExiting] = useState(false);
  const started = useRef<() => void>(undefined);
  async function leave() {
    if (!scene || reduced) return;
    setExiting(true);
    await new Promise<void>((resolve) => {
      started.current = () => {
        sound();
        setTimeout(resolve, BEAM_MS);
      };
      setTimeout(resolve, EXIT_LIMIT);
    });
    started.current = undefined;
    setExiting(false);
  }
  return { scene, setScene, exiting, leave, beam: () => started.current?.() };
}

function useTour({ data: initial, session, close }: ViewerProps) {
  const user = useCurrentUser();
  const nitro = user?.premium_type === 2;
  const reduced = useReducedMotion();
  const [data, setData] = useState(initial);
  const pages = useMemo(() => tour(initial), [initial]);
  const [{ index, choices }, setStep] = useState(() => resume(session.account, pages, initial, nitro));
  const page = pages[index];
  const tabs = useMemo(() => pages.flatMap(({ chapter }, i) => chapter && pages[i - 1]?.chapter !== chapter ? [{ chapter, i }] : []), [pages]);
  const [furthest, setFurthest] = useState(index);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const value = useMemo(() => ({ ...initialCharacter(), ...choices }), [choices]);
  const blocked = page.kind !== "edit" ? undefined : page.trait === "finalize" ? blockedTrait(value, data.stats, nitro, data.character) :
    allowedTrait(page.trait, value[page.trait], data.stats, nitro, data.character) ? undefined : page.trait;
  const saved = page.kind === "summary" || page.kind === "share";
  const theme = cardTheme(saved ? cardPalette(data.character) : 0);
  const palette = { "--cp-primary": theme.primary, "--cp-shadow": theme.shadow, "--cp-start": theme.start, "--cp-border": saved ? theme.primary : "var(--cp-dark)" } as CSSProperties;
  useModalPresence();
  useFocusLock(root);
  useEscapeLayer(close);
  const { control, play } = useCheckpointSound(session.account);
  const stagecraft = useSceneExit(reduced, () => play("exit"));
  useEffect(() => {
    if (!data.character && session.current()) remember(session.account, page, choices);
  }, [session, data.character, page, choices]);
  useLayoutEffect(() => {
    const el = root.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    el?.querySelector(".cp-content")?.scrollTo(0, 0);
  }, [page]);

  function move(to: number) {
    if (!session.current() || busy.current || to < 0 || to === index || blocked) return;
    if (to >= pages.length) return close();
    const target = pages[to];
    if ((target.kind === "summary" || target.kind === "share") && !data.character) return;
    setStep({ index: to, choices: enter(target, choices, data, nitro) });
    setFurthest(prev => Math.max(to, prev));
    setError(false);
    if (target.kind === "introduction") play("introduction");
    else if (target.kind === "stats" && page.kind !== "stats") play("stats");
    else if (target.kind === "edit" && page.kind === "stats") play("edit");
    else play(to < index ? "back" : "next");
  }
  async function save() {
    if (busy.current || !session.current() || blockedTrait(value, data.stats, getCurrentUser()?.premium_type === 2, data.character)) return;
    busy.current = true;
    setSaving(true); setError(false); play("save");
    try {
      await AppService.completeCheckpoint(session.account, session.sessionId, value, session.signal);
      if (!session.current()) return;
      await stagecraft.leave();
      if (!session.current()) return;
      setData({ ...data, character: value });
      setStep({ index: index + 1, choices: value });
      setFurthest(index + 1);
      remember(session.account, pages[index + 1], value);
      play("complete");
    } catch { if (session.current()) setError(true); }
    finally { busy.current = false; if (session.current()) setSaving(false); }
  }
  const finalize = page.kind === "edit" && page.trait === "finalize";
  const last = index === pages.length - 1;
  function step(direction: -1 | 1) {
    if (busy.current) return;
    if (direction === 1 && finalize) void save();
    else move(index + direction);
  }
  function change(v: typeof value) {
    setStep({ index, choices: { ...choices, ...changedTraits(value, v) } });
    setError(false);
  }
  return { data, user, nitro, reduced, page, index, root, value, saving, error, control, tabs, furthest,
    move, step, change, blocked, palette, saved, finalize, last, stagecraft };
}

export function Viewer(props: ViewerProps) {
  const { session, close } = props;
  const { data, user, nitro, reduced, page, index, root, value, saving, error, control, tabs, furthest,
    move, step, change, blocked, palette, saved, finalize, last, stagecraft: { scene, setScene, exiting, beam } } = useTour(props);
  const [preview, setPreview] = useState<Partial<Character>>();
  const phone = usePhone();
  const character = useMemo(() => ({ ...value, ...preview }), [value, preview]);
  const stage = exiting ? "exit" : sceneStage(page);
  function keys(e: KeyboardEvent) {
    if (!e.currentTarget.contains(e.target as Node)) return;
    if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.nativeEvent.isComposing ||
        (e.target as HTMLElement).closest("input,textarea,select,[contenteditable=true],[role=slider],[role=radio],[role=menu],.modalContainer")) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" || page.kind === "home" && e.key === "ArrowLeft") return;
    e.preventDefault(); e.stopPropagation();
    if (!finalize || e.key === "ArrowLeft") step(e.key === "ArrowLeft" ? -1 : 1);
  }
  if (!user || !session.current()) return null;
  const sharing = page.kind === "summary" && !last;
  const nextLabel = t(finalize ? "R3BPH+" : last ? "i4jeWR" : sharing ? "RDE0Sc" : "PDTjLN");
  const labeled = finalize || saved;
  const locked = !!blocked && page.kind === "edit";
  return <Layer><div className="layer cp-viewer theme-dark" data-page={page.kind === "stats" ? page.screen : page.kind === "edit" ? page.trait : page.kind}
    data-scene={scene && !!stage} role="dialog" aria-modal="true" aria-label={t("CdU/PF")} ref={root} tabIndex={-1} style={palette} onKeyDown={keys}>
    {!phone && page.kind !== "home" && !saved && <Suspense fallback={null}><Scene stage={stage} character={character} previewing={!!preview} reduced={reduced}
      pointer={root} onReady={setScene} onExit={beam} /></Suspense>}
    {!reduced && !isMock && page.kind !== "edit" && !(scene && stage) && <video src={proxied(background)} className="cp-bg" autoPlay loop playsInline muted aria-hidden />}
    <div className="cp-topbar">{control}<button type="button" className="cp-button cp-top" aria-label={t("cpT0Cq")} onClick={close}><XSmallIcon size="xs" /></button></div>
    <div className="cp-content" inert={saving}>
      {page.kind === "home" && <Home name={user.global_name || user.username} reduced={reduced} start={() => move(1)} />}
      {page.kind === "introduction" && <div className="cp-intro"><h1>2026</h1><p className="heading-xl/medium">{t(data.stats ? "7YmUVu" : "Fyr+NW")}</p>
        {!data.stats && <p className="heading-xl/medium">{t("2GRr6H")}</p>}</div>}
      {page.kind === "stats" && <StatsSlide data={data} screen={page.screen} onBack={() => move(index - 1)} onNext={() => move(index + 1)}
        sidekickComposer={page.screen === "sidekick" && data.stats?.sidekick && <SidekickComposer session={session} user={data.stats.sidekick.user} />} />}
      {page.kind === "edit" && <TraitEditor key={page.trait} trait={page.trait} value={value} stats={data.stats} saved={data.character} hasNitro={nitro}
        onChange={change} onPreview={setPreview} />}
      {page.kind === "summary" && <Summary data={data} user={user} session={session} />}
      {page.kind === "share" && <ShareCards data={data} user={user} session={session} />}
    </div>
    {page.kind !== "home" && <>
      {(error || locked) && <div className="cp-error body-sm/medium" role="alert">{t(locked && blocked ? warnings[blocked] : "fEptJP")}</div>}
      <button type="button" className="cp-button cp-control cp-back" aria-label={t("13/7kX")} disabled={locked || saving} onClick={() => step(-1)}><ArrowSmallLeftIcon color="currentColor" /></button>
      {page.kind === "summary" && <Tooltip text={t("cWdGf9")}><button type="button" className="cp-button cp-control cp-replay" aria-label={t("cWdGf9")}
        onClick={() => move(2)}><RetryIcon color="currentColor" /></button></Tooltip>}
      <button type="button" className={`cp-button cp-control cp-next${labeled ? " cp-cta" : ""}${sharing ? " cp-filled" : ""}`} aria-label={nextLabel} disabled={locked || saving}
        onKeyDown={event => { if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault(); }}
        onClick={event => { if (!finalize || event.detail < 2) step(1); }}>
        {labeled && nextLabel}{saving ? <Spinner type="spinningCircle" /> : sharing ? <ShareIcon size="refresh_sm" color="currentColor" /> :
          <ArrowSmallRightIcon size={labeled ? "refresh_sm" : "md"} color="currentColor" />}
      </button>
      {page.chapter && <div className="cp-chapters" role="tablist" aria-label={t("DyMw85")}>
        {tabs.map(({ chapter, i }) => {
          const [Icon, label] = chapters[chapter];
          const active = page.chapter === chapter;
          const available = i <= furthest && !saving && !locked;
          return <Tooltip key={chapter} text={i <= furthest ? t(label) : null}><button type="button" role="tab" aria-label={t(label)}
            aria-selected={active} disabled={!available || active} className={available || active ? "cp-reached" : ""} onClick={() => move(i)}><span /><Icon size="refresh_sm" color="currentColor" /></button></Tooltip>;
        })}
      </div>}
    </>}
  </div></Layer>;
}

function changedTraits(before: Record<Trait, number>, after: Record<Trait, number>) {
  const changed: Partial<Record<Trait, number>> = {};
  for (const trait of Object.keys(after) as Trait[]) if (after[trait] !== before[trait]) changed[trait] = after[trait];
  return changed;
}
