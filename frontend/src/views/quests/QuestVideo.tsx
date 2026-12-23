import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { Button, Text } from "@/components/common";
import { t } from "@/i18n";
import { ArrowLargeRightIcon } from "@/icons";
import { assertQuestSession, fetchQuests, questSession, reportQuestVideo } from "@/stores/quests";
import { questAsset, questVideoSource, type Quest, type QuestTask } from "./data";
import { QuestControls } from "./QuestControls";
import { QuestVideoProgress } from "./video";
import { QuestTranscript } from "./QuestTranscript";

type AwayReason = "focus" | "visibility";

function usePauseWhenAway(video: RefObject<HTMLVideoElement | null>, interrupt: () => void) {
  const [away, setAway] = useState<AwayReason>();
  const leave = useEffectEvent((reason: AwayReason) => {
    if (video.current && !video.current.paused) setAway(reason);
    interrupt();
  });
  useEffect(() => {
    const blur = () => leave("focus");
    const visibility = () => { if (document.visibilityState !== "visible") leave("visibility"); };
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", visibility);
    return () => { window.removeEventListener("blur", blur); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  return [away, setAway] as const;
}

function QuestEnd({ quest: { config }, replay, onSponsor }: { quest: Quest; replay(): void; onSponsor(): void }) {
  const label = config.cta_config?.button_label ?? config.messages.game_title;
  return <div className="quest-video-end">
    <Text variant="heading-lg/semibold" color="none">{label}</Text>
    <Text variant="body-md/normal" color="none">{config.cta_config?.subtitle ?? t("mxaHfx")}</Text>
    <span><Button variant="overlay-secondary" onClick={replay}>{t("YsCuyF")}</Button> <Button variant="overlay-primary" icon={ArrowLargeRightIcon} onClick={onSponsor}>{label}</Button></span>
  </div>;
}

export function QuestVideo({ quest, task, onProgress, onSponsor }: { quest: Quest; task: QuestTask; onProgress: (seconds: number) => void; onSponsor: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [tracker] = useState(() => new QuestVideoProgress(quest.user_status?.progress?.[task.type]?.value ?? 0));
  const [session] = useState(questSession);
  const sent = useRef(tracker.maximum);
  const inFlight = useRef(false);
  const queuedFlush = useRef(false);
  const mounted = useRef(true);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [transcript, setTranscript] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const asset = task.assets?.video;
  const src = questVideoSource(quest, task);
  async function submit(flush = false) {
    const timestamp = tracker.maximum;
    if (inFlight.current) { if (flush) queuedFlush.current = true; return; }
    if (timestamp <= sent.current || !flush && timestamp - sent.current < 6 || quest.user_status?.completed_at || !quest.user_status?.enrolled_at) return;
    inFlight.current = true;
    let accepted = false;
    try {
      await reportQuestVideo(quest.id, timestamp, session);
      sent.current = timestamp;
      accepted = true;
      if (timestamp >= task.target) await fetchQuests();
    } catch (failure) {
      if (mounted.current) { video.current?.pause(); setError(failure instanceof Error ? failure.message : t("rOx44m")); }
    } finally {
      inFlight.current = false;
      const flushAgain = queuedFlush.current && accepted;
      queuedFlush.current = false;
      if (flushAgain) void submit(true);
    }
  }
  function sample(ended = false) {
    const element = video.current;
    if (!element || error) return;
    try { assertQuestSession(session); }
    catch { element.pause(); return; }
    const maximum = tracker.observe({ position: element.currentTime, duration: element.duration, now: performance.now(),
      playing: ended || !element.paused && !element.ended, seeking: element.seeking, foreground: document.visibilityState === "visible" && document.hasFocus(), playbackRate: element.playbackRate });
    onProgress(maximum);
    void submit();
  }
  function interrupt() {
    video.current?.pause();
    tracker.interrupt();
    void submit(true);
  }
  const [away, setAway] = usePauseWhenAway(video, interrupt);
  useEffect(() => {
    mounted.current = true;
    onProgress(tracker.maximum);
    return () => { mounted.current = false; interrupt(); };
  }, []);
  const { completed_at: completed } = quest.user_status ?? {};
  return <section className="quest-video">
    {src ? <div ref={frame} className="quest-video-frame"><video ref={video} src={src} autoPlay playsInline preload="metadata" disablePictureInPicture
      onClick={() => { const element = video.current; if (element?.paused) void element.play().catch(() => undefined); else element?.pause(); }}
      aria-label={task.messages?.video_title ?? quest.config.messages.quest_name} poster={questAsset(quest.id, asset?.thumbnail)}
      onLoadedMetadata={(event) => { if (!completed && tracker.maximum < event.currentTarget.duration - 1) event.currentTarget.currentTime = tracker.maximum; }}
      onPlay={() => { setEnded(false); setAway(undefined); tracker.interrupt(); sample(); }} onTimeUpdate={(event) => { if (event.nativeEvent.isTrusted) sample(event.currentTarget.ended); }}
      onSeeking={() => { const element = video.current; tracker.interrupt(); if (!completed && element && element.currentTime > tracker.maximum) element.currentTime = tracker.maximum; }}
      onLoadedData={() => setLoaded(true)} onRateChange={() => { if (video.current) video.current.playbackRate = 1; tracker.interrupt(); }}
      onPause={() => { if (video.current?.ended) sample(true); tracker.interrupt(); void submit(true); }} onEnded={() => { sample(true); setEnded(true); tracker.interrupt(); void submit(true); }}
      onError={() => setError(t("rStN/7"))}>
      {asset?.caption && <track kind="captions" src={questAsset(quest.id, asset.caption)} label="CC" />}
    </video>
      {!loaded && !error && <p className="quest-video-away body-sm/normal" role="status">{t("kX3+aM")}</p>}
      {away && <p className="quest-video-away body-sm/normal" role="status">{t(away === "focus" ? "w6PeBF" : "9St/zK")}</p>}
      <QuestControls video={video} frame={frame} limit={() => completed ? Infinity : tracker.maximum} captions={!!asset?.caption}
        transcript={asset?.transcript ? { open: transcript, toggle: () => setTranscript(!transcript) } : undefined} />
    </div> : <p role="alert">{t("rStN/7")}</p>}
    {ended && <QuestEnd quest={quest} replay={() => void video.current?.play()} onSponsor={onSponsor} />}
    {error && <p role="alert">{error}</p>}
    {asset?.transcript && <QuestTranscript key={`${quest.id}:${session.generation}`} questId={quest.id} asset={asset.transcript} open={transcript} onToggle={setTranscript} />}
  </section>;
}
