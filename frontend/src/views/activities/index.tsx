import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, Spinner, Text } from "@/components/common";
import { activityFrameURL, type ActivityLaunchContext } from "@/discord/embeddedActivities";
import { t } from "@/i18n";
import { NativeEvents } from "@/platform/native";
import { defineStore, touch } from "@/stores/core";
import { useChannelStore } from "@/stores/channel";
import { forgetActivity, useEmbeddedActivitiesStore, useGuildWhiteboard } from "@/stores/embeddedActivities";
import { activityShimVersion } from "@/stores/embeddedActivityAccess";
import { useGuildStore } from "@/stores/guild";
import { useGuildSpaceStore } from "@/stores/guildSpace";
import { useExperimentStore } from "@/stores/experiments";
import { useMemberStore } from "@/stores/member";
import { useUserStore } from "@/stores/user";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { launchGuildWhiteboard, leaveEmbeddedActivity, requireConnectedActivity } from "@/stores/actions/embeddedActivities";
import { EmbeddedActivityRPC } from "./protocol";
import { ActivityAudioButton } from "./ActivityAudioButton";
import { MainActivityHost } from "./MainActivity";
import "./activities.css";

export { launchGuildWhiteboard };

const useWhiteboardSlots = defineStore(() => ({ v: 0, slots: new Map<string, HTMLDivElement>() }));

export function EmbeddedActivitiesHost() {
  useEmbeddedActivitiesStore((state) => state.v);
  useWhiteboardSlots((state) => state.v);
  const contexts = useEmbeddedActivitiesStore.getState().connected;
  const slots = useWhiteboardSlots.getState().slots;
  useEffect(() => NativeEvents.onConnection((event) => {
    if (event.state === "logged-out") useEmbeddedActivitiesStore.setState((state) => ({ epoch: state.epoch + 1, accountId: null, sessionId: "", connected: new Map(), instances: new Map(), v: state.v + 1 }));
  }), []);
  return <><MainActivityHost />{createPortal(<>{Array.from(contexts.values(), (context) => <WhiteboardFrame
    key={`${context.accountId}:${context.sessionId}:${context.instance.composite_instance_id}`}
    context={context} slot={slots.get(context.instance.location.guild_id ?? "")} />)}</>, document.body)}</>;
}

export function GuildWhiteboardFrame({ guildId, channelId, onError, children }: {
  guildId: string; channelId: string; onError: (error: string) => void; children: ReactNode;
}) {
  const context = useGuildWhiteboard(guildId, channelId);
  const epoch = useEmbeddedActivitiesStore((state) => state.epoch);
  const [resolved, setResolved] = useState<number>();
  useEffect(() => {
    onError("");
    const controller = new AbortController();
    const signal = controller.signal;
    void launchGuildWhiteboard(guildId, { channelId, signal }).catch((error: unknown) => {
      if (!signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) onError(error instanceof Error ? error.message : "The Whiteboard could not be opened.");
    }).finally(() => { if (!signal.aborted) setResolved(epoch); });
    return () => controller.abort();
  }, [guildId, channelId, epoch, onError]);
  const slot = useCallback((element: HTMLDivElement | null) => {
    const slots = useWhiteboardSlots.getState().slots;
    if (element) slots.set(guildId, element);
    else slots.delete(guildId);
    touch(useWhiteboardSlots);
  }, [guildId, epoch]);
  if (!context) return resolved === epoch ? children : <Spinner />;
  return <div ref={slot} className="guildWhiteboardSlot" />;
}

interface FrameBounds { left: number; top: number; width: number; height: number; clipPath: string; visible: boolean }

function useFrameBounds(slot: HTMLDivElement | undefined): FrameBounds | undefined {
  const [bounds, setBounds] = useState<FrameBounds>();
  useLayoutEffect(() => {
    if (!slot) { setBounds(undefined); return; }
    let animation = 0;
    function update() {
      if (!slot?.isConnected) { setBounds(undefined); return; }
      const rect = slot.getBoundingClientRect();
      let top = Math.max(0, rect.top), left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right), bottom = Math.min(innerHeight, rect.bottom);
      for (let ancestor = slot.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const style = getComputedStyle(ancestor);
        const box = ancestor.getBoundingClientRect();
        if (style.overflowY !== "visible") { top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom); }
        if (style.overflowX !== "visible") { left = Math.max(left, box.left); right = Math.min(right, box.right); }
      }
      const clipPath = `inset(${Math.max(0, top - rect.top)}px ${Math.max(0, rect.right - right)}px ${Math.max(0, rect.bottom - bottom)}px ${Math.max(0, left - rect.left)}px)`;
      const visible = bottom > top && right > left;
      setBounds((previous) => previous?.left === rect.left && previous.top === rect.top && previous.width === rect.width && previous.height === rect.height && previous.clipPath === clipPath && previous.visible === visible
        ? previous : { left: rect.left, top: rect.top, width: rect.width, height: rect.height, clipPath, visible });
    }
    const schedule = () => { cancelAnimationFrame(animation); animation = requestAnimationFrame(update); };
    const observer = new ResizeObserver(schedule);
    observer.observe(slot);
    for (let ancestor = slot.parentElement; ancestor; ancestor = ancestor.parentElement) observer.observe(ancestor);
    document.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    update();
    return () => { observer.disconnect(); cancelAnimationFrame(animation); document.removeEventListener("scroll", schedule, true); window.removeEventListener("resize", schedule); };
  }, [slot]);
  return bounds;
}

function WhiteboardFrame({ context, slot }: { context: ActivityLaunchContext; slot?: HTMLDivElement }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [frameId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const runtime = useRef<EmbeddedActivityRPC | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [shim] = useState(activityShimVersion);
  const [audible, setAudible] = useState(false);
  const [muted, setMuted] = useState(false);
  const [source] = useState(() => {
    try { return { url: activityFrameURL(context, frameId, shim), authorization: isApplicationInTestMode(context.application.id) ? useApplicationTestMode.getState().authorizationGeneration : null }; }
    catch { return { error: "Discord did not supply a current activity instance." }; }
  });
  const bounds = useFrameBounds(slot);
  useLayoutEffect(() => { runtime.current?.setVisible(bounds?.visible === true, muted); }, [bounds?.visible, muted]);
  useLayoutEffect(() => {
    const iframe = frame.current;
    if (!iframe) return;
    if (source.authorization !== (isApplicationInTestMode(context.application.id) ? useApplicationTestMode.getState().authorizationGeneration : null)) {
      iframe.removeAttribute("src");
      forgetActivity(context);
      return;
    }
    const rpc = new EmbeddedActivityRPC(context, frameId, iframe, setError, shim === "2" ? setAudible : undefined);
    runtime.current = rpc;
    let invalidated = false;
    const check = () => {
      if (invalidated) return;
      try { requireConnectedActivity(context); }
      catch {
        invalidated = true;
        rpc.dispose();
        iframe.removeAttribute("src");
        forgetActivity(context);
      }
    };
    const unsubscribe = [useEmbeddedActivitiesStore.subscribe(check), useChannelStore.subscribe(check), useGuildStore.subscribe(check), useGuildSpaceStore.subscribe(check), useMemberStore.subscribe(check), useUserStore.subscribe(check), useExperimentStore.subscribe(check)];
    rpc.setVisible(bounds?.visible === true, muted);
    return () => { for (const off of unsubscribe) off(); rpc.dispose(); runtime.current = null; };
  }, [context.accountId, context.sessionId, context.instance.composite_instance_id, frameId]);
  async function leave() {
    setLeaving(true); setError("");
    try { await leaveEmbeddedActivity(context); }
    catch { setError("The activity could not be left."); setLeaving(false); }
  }
  return <div className="guildWhiteboardActivity" style={bounds?.visible ? { position: "fixed", left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height, clipPath: bounds.clipPath } : { display: "none" }}>
    {!loaded && !error && !source.error && <div className="activityLoading" role="status"><Spinner /></div>}
    {source.url && <iframe ref={frame} title={context.application.name} src={source.url} className="guildWhiteboardIframe" allow="autoplay; encrypted-media" sandbox="allow-pointer-lock allow-scripts allow-same-origin allow-forms" referrerPolicy="origin"
      onLoad={() => { setLoaded(true); runtime.current?.hello(); }} />}
    <div className="activityFrameControls">
      <ActivityAudioButton audible={audible} muted={muted} onChange={setMuted} />
      <Button size="small" variant="secondary" submitting={leaving} onClick={() => void leave()}>{t("R/FK4A")}</Button>
    </div>
    {(error || source.error) && <div className="activityFrameError" role="alert"><Text color="text-feedback-critical">{error || source.error}</Text></div>}
  </div>;
}
