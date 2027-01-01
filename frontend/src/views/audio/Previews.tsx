import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Button, Spinner, Text, Tooltip } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { useSettingVisible } from "../settings/search";
import { ProtoToggle } from "../settings/controls";
import { SettingRow } from "../settings/ui";
import { DeviceField, type useDevices } from "./Devices";
import { BackgroundPicker } from "./background/Picker";
import { permitted, type Background } from "./background/choices";
import { applyBackground, currentBackground, previewSetting, saveBackground } from "./background/preference";
import { isMock } from "@/platform/native";
import { useVoiceDraft } from "../composer/voiceDraft";
import { useLiveVoice } from "./liveVoice";
import { capture, inputProcessing, monitorMicrophone, playCamera, useAudio } from "./media";
import { isolateMicTest, recordingVoice } from "./micTest";

function mediaError(error: unknown, device: string) {
  if (error instanceof DOMException) {
    switch (error.name) {
      case "SecurityError":
      case "NotAllowedError": return `Access blocked. Allow ${device} access in your browser and system settings.`;
      case "NotFoundError":
      case "OverconstrainedError": return `No matching ${device} found. Check the connection or choose another device.`;
      case "NotReadableError": return `Can't use this ${device}. Another app may be using it.`;
    }
  }
  return error instanceof Error ? error.message : `Can’t start the ${device} preview.`;
}

function usePreview(kind: "audio" | "video", start: (signal: AbortSignal, ended: () => void, cancel: () => void) => Promise<void>, onStop?: () => void) {
  const [state, setState] = useState<"idle" | "pending" | "playing">("idle");
  const [error, setError] = useState("");
  const session = useRef<AbortController | null>(null);
  const input = useAudio((s) => kind === "audio" ? s.audioinput : s.videoinput);
  const processing = useAudio((s) => kind === "audio" ? inputProcessing(s) : null);
  const output = useAudio((s) => kind === "audio" ? s.audiooutput : null);
  const device = kind === "audio" ? "microphone" : "camera";
  const unavailable = isMock && kind === "video" ? !HTMLCanvasElement.prototype.captureStream :
    !navigator.mediaDevices?.getUserMedia || (kind === "audio" && typeof AudioContext === "undefined");
  function stop(message = "") {
    session.current?.abort();
    session.current = null;
    setError(message);
    setState("idle");
  }
  const initialInput = useRef(input);
  const dismiss = useEffectEvent(() => onStop?.());
  function finish(message = "") {
    stop(message);
    if (!onStop) return;
    if (message) showToast(message, { kind: "error" });
    dismiss();
  }
  useLayoutEffect(() => {
    stop();
    let disposed = false;
    function hide() {
      if (disposed) return;
      if (onStop) disposed = true;
      finish();
    }
    function onVisibilityChange() { if (document.hidden) hide(); }
    if (onStop) queueMicrotask(() => {
      if (disposed) return;
      if (document.hidden || initialInput.current !== input) return hide();
      if (unavailable) return finish(`This browser can’t preview your ${device}.`);
      void toggle();
    });
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      disposed = true;
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      session.current?.abort();
    };
  }, [input, output, processing]);
  async function toggle() {
    if (session.current) return stop();
    const controller = new AbortController();
    session.current = controller;
    setState("pending");
    setError("");
    try {
      await start(controller.signal, () => finish(`The ${device} disconnected or lost access.`), stop);
      if (!controller.signal.aborted) setState("playing");
    } catch (reason) {
      if (!controller.signal.aborted) finish(mediaError(reason, device));
    }
  }
  return { state, toggle, stop, unavailable, error: unavailable ? `This browser can’t test your ${device}.` : error };
}

const guide = "https://support.discord.com/hc/articles/360045138471";
const noInput = "https://support.discord.com/hc/articles/214925018";

function MicCaption({ detected }: { detected: boolean }) {
  if (detected) return t("bp3JOV");
  return <>
    <Text tag="span" variant="body-xs/semibold" color="text-default">{t("bgn75v")}</Text>{" "}
    {t("MA+OZh")} <a {...contentLink(noInput)}>{t("RYKKox")}</a>
  </>;
}

export function MicTest({ refresh, compact }: { refresh: () => void; compact?: boolean }) {
  const meter = useRef<HTMLMeterElement>(null);
  const [detected, setDetected] = useState(true);
  const connected = useLiveVoice(s => s.call?.phase === "connected");
  const recording = useVoiceDraft(recordingVoice);
  const test = usePreview("audio", async (signal, ended, cancel) => {
    if (!meter.current) return;
    setDetected(true);
    const isolated = isolateMicTest(signal, cancel);
    await monitorMicrophone(isolated, ended, meter.current, refresh, setDetected);
  });
  const playing = test.state === "playing";
  const idle = test.state === "idle";
  const start = compact ? "sG+MGg" : "gyljWE", end = compact ? "Yp3SbJ" : "I6OnJ3";
  return <div className="micTest" data-compact={compact}>
    {compact && <Text variant="body-md/medium" color="text-strong">{t("JdUas1")}</Text>}
    <div className="micTestControls">
      <Tooltip text={connected && idle ? t("9viE2A") : null} labelChild={false}>
        <div className="micTestAction">
          <span className={compact ? "body-sm/medium" : "body-md/medium"} aria-hidden>{t(end)}</span>
          <Button size={compact ? "small" : undefined} variant={compact ? "secondary" : undefined} disabled={test.unavailable || recording} fullWidth onClick={e => {
            if (e.isTrusted && !document.hidden) void test.toggle();
          }}>{t(idle ? start : playing ? end : "4gTnU0")}</Button>
        </div>
      </Tooltip>
      <div className="micTestTrack"><meter className="micTestMeter" ref={meter} aria-label={t("ye+BAy")} min={0} max={1} /></div>
      <Text role="status" aria-atomic="true" className="micTestCaption" variant="body-xs/normal" color={test.error ? "text-feedback-critical" : "text-subtle"}>
        {test.error || (playing && <MicCaption detected={detected} />)}
      </Text>
    </div>
    {!compact && <Text variant="body-sm/normal" color="text-subtle" style={{ visibility: playing && !detected ? "hidden" : "visible" }}>
      {tx("V+B3FH", { guideURL: guide, $link: (children, key) => <a key={key} {...contentLink(guide)}>{children}</a> })}
    </Text>}
  </div>;
}

type Feed = { stream: MediaStream; signal: AbortSignal; deviceId?: string };

export function cameraPlaying(video: HTMLVideoElement | null) {
  return !document.hidden && video?.srcObject != null && !video.paused && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
}

export function useCameraPreview({ refresh, onStop, background }: {
  refresh?: () => void; onStop?: () => void; background?: Background;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [initial] = useState(currentBackground);
  const choice = background === undefined ? initial : background;
  const [feed, setFeed] = useState<Feed>();
  const [status, setStatus] = useState<"pending" | "ready" | "failed">("pending");
  const me = useCurrentUser();
  const auth = useUserStore(s => s.authSession);
  const allowed = permitted(choice, me);
  const test = usePreview("video", async (signal, ended) => {
    const source = isMock ? (await import("@/platform/mock/camera")).previewCamera : capture;
    const stream = await source("video", signal, ended);
    if (signal.aborted) return;
    setFeed({ stream, signal, deviceId: stream.getVideoTracks()[0]?.getSettings().deviceId });
    refresh?.();
  }, onStop);
  const stop = useEffectEvent(() => { test.stop(); onStop?.(); });
  useLayoutEffect(() => {
    const stale = () => {
      if (useUserStore.getState().authSession !== auth) stop();
    };
    return useUserStore.subscribe(stale);
  }, [auth]);
  useLayoutEffect(() => {
    if (!feed || feed.signal.aborted || !ref.current) return;
    const video = ref.current, raw = feed.stream;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, feed.signal]);
    setStatus("pending");
    function failed() {
      if (signal.aborted) return;
      controller.abort();
      setStatus("failed");
      if (background === undefined) stop();
    }
    async function start() {
      if (!allowed) return failed();
      const stream = choice == null ? raw : await (await import("./background/filter")).filteredCamera(raw, choice, signal, failed);
      await playCamera(video, stream, signal, failed);
      if (!signal.aborted) setStatus("ready");
    }
    void start().catch(failed);
    return () => controller.abort();
  }, [feed, choice, allowed, background]);
  const ready = test.state === "playing" && status === "ready" && allowed;
  const failed = test.state === "playing" && status === "failed";
  return { ref, test, ready, failed, deviceId: feed?.deviceId, choice };
}

export function CameraTest({ inventory }: { inventory: ReturnType<typeof useDevices> }) {
  const [background, select] = useState(currentBackground);
  const dirty = useRef<ReturnType<typeof applyBackground>>(undefined);
  useLayoutEffect(() => () => {
    if (dirty.current) void saveBackground(dirty.current);
  }, []);
  const { ref, test, ready, failed } = useCameraPreview({ refresh: inventory.refresh, background });
  const preview = test.state !== "idle";
  const supported = isMock || preview || inventory.devices.some(device => device.kind === "videoinput");
  const showVideo = useSettingVisible(t("JIf4v7"));
  return <>
    <div className="settingsCameraPreview" hidden={!showVideo && !preview}>
      <div className="cameraTest">
        <video ref={ref} muted playsInline hidden={!ready} aria-label={t("8B0UDr")} />
        {preview && !ready && !failed && <Spinner aria-label={t("pfChQr")} />}
        {failed && <Text role="alert" color="text-feedback-critical">{t("8n9gj5")}</Text>}
        {!preview && <Button disabled={test.unavailable} onClick={() => void test.toggle()}>{t("JIf4v7")}</Button>}
      </div>
      {preview && <Button variant="secondary" disabled={test.unavailable} onClick={() => void test.toggle()}>{t(test.state === "playing" ? "ItuPbp" : "4gTnU0")}</Button>}
    </div>
    {test.error && <Text color="text-feedback-critical" role="alert">{test.error}</Text>}
    <ProtoToggle path={previewSetting} title={t("3Ppr1h")} subtitle={t("WNbX4O")} />
    <SettingRow title={t("FsQ3OR")}><DeviceField kind="videoinput" inventory={inventory} /></SettingRow>
    {supported && <SettingRow title={t("lZTUPs")}><BackgroundPicker value={background} select={value => {
      dirty.current = applyBackground(value);
      if (dirty.current) select(value);
    }} /></SettingRow>}
  </>;
}
