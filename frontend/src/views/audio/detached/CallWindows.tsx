import { useEffectEvent, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { LayerDocument } from "@/components/common/layer/Layer";
import type { Channel, VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { resolveKeybind, shortcutFromEvent, useKeybinds } from "@/keybinds";
import { KeyboardShortcuts } from "@/screens/AppShell/KeyboardShortcuts";
import { runComposerShortcut } from "@/views/composer/store";
import { SvgMasks } from "@/icons";
import { useChannel, useRelationshipStore, useVoiceStateStore } from "@/stores";
import { useParticipantVideo } from "@/stores/participantVideo";
import { StageRoom } from "@/views/stage/StageRoom";
import { CallTile } from "../CallRoster";
import { openVoiceChat } from "../callShortcuts";
import { useCallURL } from "../calls";
import { JoinedCall } from "../JoinedCall";
import { pictureConnection, toggleVoiceMute, useLiveVoice } from "../liveVoice";
import { toggleDeafen } from "../media";
import { useCallName } from "../ScreenShare";
import { StreamTile, useTileIdentity } from "../StreamTile";
import { VoiceEffectVisuals, type VoiceEffectTargets } from "../VoiceEffectLayer";
import { CallWindowContext, WindowTools } from "./Controls";
import { participant, useDetached, useWindowAccess, type DetachedCall } from "./windows";

function DetachedTile({ entry, channel, state }: { entry: DetachedCall; channel: Channel; state: VoiceState }) {
  const { name } = useTileIdentity(channel, state);
  const { surface, tile } = entry;
  const [targets] = useState<VoiceEffectTargets>(() => ({ users: new Map() }));
  const [idle, setIdle] = useState(false);
  useParticipantVideo(s => s.v);
  const title = tile?.stream ? t("/DC1y9", { username: name }) : name;
  useLayoutEffect(() => surface.title(title), [surface, title]);
  useLayoutEffect(() => {
    const { view } = surface;
    let timer: number;
    function show() {
      setIdle(false);
      view.clearTimeout(timer);
      timer = view.setTimeout(() => setIdle(true), 2000);
    }
    show();
    view.addEventListener("pointermove", show);
    view.addEventListener("keydown", show);
    return () => {
      view.clearTimeout(timer);
      view.removeEventListener("pointermove", show);
      view.removeEventListener("keydown", show);
    };
  }, [surface]);
  const toggle = surface.toggleFullscreen;
  return <section className="callWindowTile" aria-label={title} data-idle={idle}>
    {tile?.stream ? <StreamTile state={state} channel={channel} focused select={toggle} /> : <>
      <CallTile channel={channel} state={state} targets={targets} compact={false} focused detachedTile select={toggle} />
      <VoiceEffectVisuals channel={channel} targets={targets} />
    </>}
    <div className="callWindowActions"><WindowTools /></div>
  </section>;
}

function WindowShortcuts({ entry, chat }: { entry: DetachedCall; chat: () => void }) {
  const [help, setHelp] = useState(false);
  const { view } = entry.surface;
  const keydown = useEffectEvent((event: KeyboardEvent) => {
    const { channelId, connection, tile } = entry;
    const doc = entry.surface.mount.ownerDocument;
    const active = () => pictureConnection(channelId) === connection && useDetached.getState().includes(entry);
    if (!event.isTrusted || event.defaultPrevented || doc.hidden || !doc.hasFocus() || !active()) return;
    const chord = shortcutFromEvent(event);
    if (!chord) return;
    const action = resolveKeybind(chord, false, useKeybinds.getState());
    if (action === "shortcuts" && help) {
      event.preventDefault();
      if (!event.repeat) setHelp(false);
      return;
    }
    if (doc.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
    if (action === "mute" || action === "deafen" || action === "shortcuts") {
      event.preventDefault();
      if (event.repeat) return;
      if (action === "mute") toggleVoiceMute();
      else if (action === "deafen") toggleDeafen();
      else setHelp(true);
    } else if (!tile && (action === "gif" || action === "sticker" || action === "emoji")) {
      event.preventDefault();
      if (event.repeat || document.querySelector('[role="alertdialog"], [role="menu"], [role="dialog"]')) return;
      chat();
      requestAnimationFrame(() => { if (active()) runComposerShortcut(channelId, action); });
    }
  });
  useLayoutEffect(() => {
    view.addEventListener("keydown", keydown);
    return () => view.removeEventListener("keydown", keydown);
  }, [view]);
  return help ? <KeyboardShortcuts onClose={() => setHelp(false)} /> : null;
}

function DetachedView({ entry }: { entry: DetachedCall }) {
  const { surface, tile, channelId } = entry;
  const channel = useChannel(channelId);
  const call = useLiveVoice(s => s.call);
  const local = useWindowAccess(channelId);
  const url = useCallURL(channel);
  const title = useCallName(channel);
  const current = () => tile && channel ? participant(channel, entry) : undefined;
  useRelationshipStore(current);
  const state = useVoiceStateStore(current);
  const valid = !!call && !!url && !!channel && local === entry.local && pictureConnection(channelId) === entry.connection && (!tile || !!state);
  useLayoutEffect(() => {
    if (!valid) surface.close();
    else if (!tile) surface.title(title);
  }, [surface, valid, title, tile]);
  if (!valid) return null;
  function chat() {
    if (!channel) return;
    surface.focus(true);
    openVoiceChat(channel);
  }
  return createPortal(<LayerDocument value={surface.mount.ownerDocument}>
    <CallWindowContext value={entry}>
      <SvgMasks />
      <WindowShortcuts entry={entry} chat={chat} />
      {state ? <DetachedTile channel={channel} entry={entry} state={state} /> : call.stageId ? <StageRoom channel={channel} /> :
        <JoinedCall channel={channel} call={call} url={url} expanded expand={chat} />}
    </CallWindowContext>
  </LayerDocument>, surface.mount);
}

export function CallWindows() {
  const entries = useDetached();
  useLayoutEffect(() => () => {
    for (const entry of useDetached.getState()) entry.surface.close();
  }, []);
  return entries.map(entry => <DetachedView key={entry.key} entry={entry} />);
}
