import { create } from "zustand";
import type { Activity } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { ClipsIcon } from "@/icons";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import type { ScreenProfile } from "@/platform/types";
import { getActivities } from "@/stores/presence";
import { base64 } from "@/utils/mediaBytes";
import { snowflake } from "@/utils/snowflake";
import { clipSession, recordSavedClip, type ClipSession } from "./library";
import { clipSaved, clipSessionEnded } from "./reminders";
import { useClipSettings } from "./clipSettings";
import { basicCapture, clipEncoding, ClipRecorder, exportMP4 } from "./recorder";

export interface ClipSource {
  account: string;
  callId: string;
  share: number;
  profile: ScreenProfile;
  windowName(): string | undefined;
}

export function clipGame(label: string | undefined, activities: readonly Activity[]) {
  if (!label || label.length > 128 || /[\p{Cc}\p{Cf}]/u.test(label)) return;
  const games = activities.filter((a) => a.type === 0 && a.name === label && a.application_id && snowflake(a.application_id));
  if (games.length === 1) return { applicationId: games[0].application_id, applicationName: games[0].name };
}

function playing(source: ClipSource) {
  return clipGame(source.windowName(), getActivities(source.account));
}

interface Capture {
  owner: ClipSession;
  source: ClipSource;
  controller: AbortController;
  recorder?: ClipRecorder;
  game?: { applicationId?: string; applicationName: string };
}

interface CaptureState { source?: ClipSource; phase: "off" | "starting" | "recording" | "saving" }
export const useClipCapture = create<CaptureState>(() => ({ phase: "off" }));
let active: Capture | undefined;
let signaling = Promise.resolve();
function signal(capture: Capture, enabled: boolean) {
  const { owner, source } = capture;
  const request = signaling.then(() => {
    if (enabled && active !== capture) return;
    return DiscordService.setClipCapture(owner.account, owner.session, source.callId, source.share, enabled);
  });
  signaling = request.catch(() => undefined);
  return request;
}

export function setClipSource(source?: ClipSource) {
  if (source === useClipCapture.getState().source) return;
  stopClipping();
  useClipCapture.setState({ source });
}

export function stopClipping() {
  const capture = active;
  if (!capture) return;
  active = undefined;
  capture.owner.signal.removeEventListener("abort", stopClipping);
  capture.controller.abort();
  capture.recorder?.close();
  clipSessionEnded(capture.game);
  void signal(capture, false).catch(() => {
    if (!capture.owner.signal.aborted && useClipCapture.getState().source === capture.source) showToast(t("iufib1"), { kind: "error" });
  });
  useClipCapture.setState({ phase: "off" });
}

export async function startClipping(source: ClipSource) {
  const owner = clipSession();
  if (active || source !== useClipCapture.getState().source || !owner?.nitro || source.account !== owner.account) return;
  const capture: Capture = { source, owner, controller: new AbortController(), game: playing(source) };
  active = capture;
  owner.signal.addEventListener("abort", stopClipping, { once: true });
  useClipCapture.setState({ phase: "starting" });
  const fail = () => {
    if (active !== capture) return;
    stopClipping();
    showToast(t("aXOz9a"), { kind: "error" }, ClipsIcon);
  };
  try {
    const settings = useClipSettings.getState();
    let config = clipEncoding(source.profile, settings);
    if (!(await VideoEncoder.isConfigSupported(config)).supported) {
      config = clipEncoding(source.profile, { ...basicCapture, clipsLength: settings.clipsLength });
      if (!(await VideoEncoder.isConfigSupported(config)).supported) return fail();
    }
    if (active !== capture) return;
    await signal(capture, true);
    if (active !== capture) return;
    capture.recorder = new ClipRecorder(config, () => {
      if (active === capture) useClipCapture.setState({ phase: "recording" });
    }, fail, settings.clipsLength);
  } catch { fail(); }
}

export function capturePicture(share: number, picture: VideoFrame) {
  if (active?.source.share === share) active.recorder?.frame(picture);
}

export async function saveClip() {
  const capture = active;
  if (!capture?.recorder || useClipCapture.getState().phase !== "recording") return;
  const { owner, source, controller } = capture;
  const { signal } = controller;
  useClipCapture.setState({ phase: "saving" });
  try {
    const snapshot = await capture.recorder.snapshot();
    if (signal.aborted) return;
    if (!snapshot) { showToast(t("1ZbZuh"), { kind: "error" }); return; }
    const { data, durationMs } = await exportMP4(snapshot, signal);
    signal.throwIfAborted();
    const game = capture.game && capture.game.applicationId === playing(source)?.applicationId ? capture.game : undefined;
    const clip = await DiscordService.saveLocalClip(owner.account, owner.session, source.callId, source.share,
      { data: base64(data), durationMs, ...game }, signal);
    if (active !== capture) return;
    recordSavedClip(clip);
    clipSaved(clip, capture.game);
    if (useClipSettings.getState().remindersEnabled) showToast(t("zrZ5VX"), { kind: "success" }, ClipsIcon);
  } catch {
    if (!signal.aborted) showToast(t("1ZbZuh"), { kind: "error" }, ClipsIcon);
  } finally {
    if (active === capture) useClipCapture.setState({ phase: "recording" });
  }
}
