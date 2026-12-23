import { useContext, useLayoutEffect, useRef, useState } from "react";
import { MediaPlayback } from "../mediaPip/report";
import { Button, Spinner, Text, useEscapeLayer } from "@/components/common";
import { t } from "@/i18n";
import { PlayIcon, TiktokNeutralIcon, XSmallIcon, YoutubeNeutralIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { proxied, type VideoEmbed } from "@/platform/native";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useUserStore } from "@/stores/user";
import { discordMediaURL } from "@/utils/externalURL";
import { playVideoEmbed } from "./videoEmbedSession";
import "./videoEmbed.css";

interface Props {
  provider: VideoEmbed["provider"];
  videoId: string;
  start?: number;
  end?: number;
  surface: VideoEmbed["surface"];
  label: string;
  poster?: string;
  onIntent?(): void;
}

type Stage = "confirm" | "loading" | "playing" | "failed";
let dismissCurrent: (() => void) | undefined;

function reviewVideo(video: VideoEmbed) {
  const { accountId, sessionId, epoch } = useEmbeddedActivitiesStore.getState();
  const { authSession } = useUserStore.getState();
  function current() {
    const user = useUserStore.getState(), gateway = useEmbeddedActivitiesStore.getState();
    return user.authSession === authSession && user.currentUserId === accountId &&
      gateway.epoch === epoch && gateway.accountId === accountId && gateway.sessionId === sessionId;
  }
  return { video, accountId, sessionId, current };
}

function useVideoReview() {
  const report = useContext(MediaPlayback);
  const [review, setReview] = useState<ReturnType<typeof reviewVideo>>();
  const [stage, setStage] = useState<Stage>("confirm");
  const slot = useRef<HTMLDivElement>(null);
  const consent = useRef<HTMLDivElement>(null);
  const posterButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (consent.current) consent.current.focus({ preventScroll: true });
    if (stage === "loading") slot.current?.focus({ preventScroll: true });
    if (!review && restoreFocus.current) {
      restoreFocus.current = false;
      posterButton.current?.focus({ preventScroll: true });
    }
  }, [review, stage]);

  const dismiss = () => setReview(undefined);
  const close = () => { restoreFocus.current = true; dismiss(); };
  const [focused, setFocused] = useState(false);
  useEscapeLayer(close, focused && !!review);
  const focusEvents = {
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
  };
  useLayoutEffect(() => {
    if (!review) return;
    const check = () => { if (!review.current()) dismiss(); };
    const offSession = useEmbeddedActivitiesStore.subscribe(check);
    const offAccount = useUserStore.subscribe(check);
    check();
    return () => { offSession(); offAccount(); };
  }, [review]);

  const playing = stage === "loading" || stage === "playing";
  useLayoutEffect(() => {
    if (!review || !playing || !slot.current || !review.current()) return;
    const { accountId, sessionId, video } = review;
    if (!accountId || !sessionId) { setStage("failed"); return; }
    dismissCurrent?.();
    dismissCurrent = dismiss;
    const stop = playVideoEmbed(slot.current, accountId, sessionId, video,
      () => setStage("playing"), () => setStage("failed"), report);
    return () => {
      if (dismissCurrent === dismiss) dismissCurrent = undefined;
      stop();
    };
  }, [playing, review, report]);

  function begin(video: VideoEmbed) {
    setReview(reviewVideo(video));
    setStage("confirm");
  }
  return { review, stage, playing, slot, consent, posterButton, focusEvents, begin, dismiss, close, play: () => setStage("loading") };
}

export function VideoEmbedPlayer({ provider, videoId, start = 0, end = 0, surface, label, poster, onIntent }: Props) {
  const { review, stage, playing, slot, consent, posterButton, focusEvents, begin, dismiss, close, play } = useVideoReview();
  const tiktok = provider === "tiktok";
  const name = t(tiktok ? "es1Jsd" : "aS6cK4");
  const Icon = tiktok ? TiktokNeutralIcon : YoutubeNeutralIcon;
  const src = !review && (poster?.startsWith("blob:") ? poster : proxied(discordMediaURL(poster)));
  if (!review) return <div className="videoEmbedPlayer">
    <button ref={posterButton} className="videoEmbedPoster wc-focus-ring" aria-label={`${t("R3aFPe")}: ${label}`}
      onClick={() => {
        onIntent?.();
        begin({ provider, videoId, start, end, surface });
      }}>
      {src && <img src={src} alt="" />}
      <span>{src ? <PlayIcon size="lg" /> : <><Icon size="lg" />{name}</>}</span>
    </button>
  </div>;

  const watch = tiktok ? `https://www.tiktok.com/player/v1/${videoId}` : `https://www.youtube.com/watch?v=${videoId}${start ? `&t=${start}s` : ""}`;
  const link = <a {...contentLink(watch, dismiss)}>{t(tiktok ? "q5jLJB" : "LLpxJ5")}</a>;
  if (playing) return <div className="videoEmbedPlayer videoEmbedActive" {...focusEvents}>
    <div ref={slot} tabIndex={-1} className="videoEmbedViewport" role="group" aria-label={label} aria-busy={stage === "loading"}>
      {stage === "loading" && <Spinner />}
    </div>
    <div className="videoEmbedBar">{link}
      <Button variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("WAI6xu")} onClick={close} />
    </div>
  </div>;

  return <div ref={consent} tabIndex={-1} className="videoEmbedPlayer videoEmbedConsent" role="group" aria-label={label} {...focusEvents}>
    {stage === "failed" ? <Text role="alert" variant="body-sm/medium">{t("u7vKPs")}</Text> :
      <Text variant="body-sm/medium">{name} receives your IP address and playback data when you play this video.
        {surface === "gallery" && " It starts muted."}
        {surface === "changelog" && " For fullscreen playback, open it on YouTube."}
      </Text>}
    <div className="videoEmbedButtons">
      <Button size="small" variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
      <Button size="small" icon={PlayIcon} onClick={play}>{t(stage === "failed" ? "hxmQ/e" : "RscU7I")}</Button>
    </div>
    {link}
  </div>;
}
