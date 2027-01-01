import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Modal, Tooltip, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { ChannelType, type Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { SendMessageIcon, StopIcon, TrashIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { getChannel, getForumParent, getFriendNickname, getUser, useChannel, useGuild, useUserStore } from "@/stores";
import { channelIconURL, guildIconURL, userAvatarURL } from "@/utils/cdn";
import { privateChannelName } from "@/utils/names";
import { VoicePlayback } from "@/views/chat/accessories/media";
import { mediaTime } from "@/views/chat/accessories/mediaTime";
import { ChannelIcon } from "@/views/guilds/ChannelIcon";
import { useUIState } from "@/views/uiState";
import { ReplyBar } from "./ReplyBar";
import { TypingIndicator } from "./TypingIndicator";
import { discardVoice, finishVoice, useVoiceDraft, type VoiceDraft } from "./voiceDraft";
import "./voiceMessage.css";

type Session = VoiceDraft["session"];

const COLLAPSE_MS = 100;

function collapsed(since: number | undefined, now: number, index: number, count: number) {
  if (since == null) return 1;
  const delay = count > 1 ? (1 - index / (count - 1)) * 40 : 0;
  const progress = Math.max(0, Math.min((now - since - delay) / 60, 1));
  return 1 - progress * progress;
}

interface CaptureWaveProps { session: Session; live: boolean; reduced: boolean; collapsing: boolean; onCollapsed(): void }

function CaptureWave({ session, live, reduced, collapsing, onCollapsed }: CaptureWaveProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const levels = useRef<number[]>([]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const values = levels.current;
    let since: number | undefined;
    let last = 0, level = 0;
    function draw(now: number) {
      if (!canvas || !ctx) return;
      const ratio = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(32 * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(32 * ratio);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      if (live && now - last >= 48) {
        level += (session.level / 255 - level) * 0.45;
        values.push(level);
        last = now - (now - last) % 48;
      }
      const count = Math.ceil(width / 6) + 2;
      if (values.length > count) values.splice(0, values.length - count);
      ctx.clearRect(0, 0, width, 32);
      ctx.fillStyle = getComputedStyle(canvas).color;
      ctx.beginPath();
      const shift = live && !reduced ? (now - last) / 8 : 0;
      for (let i = 0; i < count; i++) {
        const height = 2 + (values[values.length - i - 1] ?? 0) * 22 * collapsed(since, now, i, count);
        ctx.roundRect(width - shift - 6 * i - 2, (32 - height) / 2, 2, height, 1);
      }
      ctx.fill();
    }
    const observer = new ResizeObserver(() => draw(performance.now()));
    observer.observe(canvas);
    if (!live && !collapsing) return () => observer.disconnect();
    let frame = requestAnimationFrame(function tick(now) {
      if (collapsing) since ??= now;
      draw(now);
      if (since != null && now - since >= COLLAPSE_MS) return onCollapsed();
      frame = requestAnimationFrame(tick);
    });
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [live, reduced, session, collapsing, onCollapsed]);
  return <canvas ref={ref} className="voiceCaptureWave" aria-hidden />;
}

function Timer({ start, recorded, reduced }: { start?: number; recorded?: number; reduced: boolean }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (start == null) return;
    const timer = setInterval(() => setSeconds(Math.floor((performance.now() - start) / 1000)), 250);
    return () => clearInterval(timer);
  }, [start]);
  const warning = seconds >= 1185 ? "urgent" : seconds >= 1170 ? "approaching" : undefined;
  return <span role="timer" className={cx("voiceTime body-sm/normal", start != null && "recording", warning, reduced && "reduced")}>{mediaTime(recorded ?? seconds)}</span>;
}

function Controls({ draft }: { draft: VoiceDraft }) {
  const send = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion();
  const { phase, session } = draft;
  const enabled = phase === "recording" || phase === "recorded";
  const [settled, setSettled] = useState("url" in draft);
  const onCollapsed = useCallback(() => setSettled(true), []);
  const collapsing = "url" in draft && !settled && !reduced;
  useLayoutEffect(() => {
    if (enabled && document.activeElement === document.body) send.current?.focus();
  }, [enabled]);
  return <div className="voiceBar" role="group" aria-label={t("lwy6aX")} aria-busy={!enabled}>
    {"url" in draft && !collapsing ? <VoicePlayback src={draft.url} seconds={draft.note.duration_secs} waveform={draft.note.waveform} /> :
      <div className="voiceCapture">
        {phase === "recording" && <Tooltip text={t("hHBkuG")} labelChild={false}>
          <button type="button" className="voiceBarButton" aria-label={t("cmFRF+")} onClick={() => finishVoice(draft)}><StopIcon size="refresh_sm" /></button>
        </Tooltip>}
        <CaptureWave session={session} live={phase === "recording"} reduced={reduced} collapsing={collapsing} onCollapsed={onCollapsed} />
        <Timer start={phase === "recording" ? draft.start : undefined} recorded={"note" in draft ? Math.round(draft.note.duration_secs) : undefined} reduced={reduced} />
      </div>}
    <div className="voiceBarDivider" />
    <Tooltip text={t("oyYWHE")} labelChild={false}><button type="button" className="voiceBarButton" aria-label={t("RdK9sV")}
      disabled={phase === "sending"} onClick={() => discardVoice(draft)}><TrashIcon size="refresh_sm" /></button></Tooltip>
    <Tooltip text={t("TXNS7S")} labelChild={false}><button type="button" ref={send} className="button textAreaButton sendButton" aria-label={t("+8GStU")}
      disabled={!enabled} onClick={() => finishVoice(draft, true)} onKeyDown={e => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.nativeEvent.isComposing) finishVoice(draft, true);
      }}><SendMessageIcon size="refresh_sm" /></button></Tooltip>
  </div>;
}

export function VoiceMessage({ channel, draft }: { channel: Channel; draft: VoiceDraft }) {
  const reply = useUIState(s => s.replies[channel.id]);
  return <form data-composer-channel={channel.id} className="form formWithLoadedChatInput" onSubmit={e => e.preventDefault()}>
    <div className="channelTextArea channelTextAreaWithTypingIndicator">
      {reply && <div className="stackedBars"><ReplyBar channel={channel} reply={reply} /></div>}
      <div className={cx("scrollableContainer themedBackground", !!reply && "hasStackedBar")}>
        <div className="inner innerVoiceRecording"><Controls draft={draft} /></div>
      </div>
    </div>
    <TypingIndicator channelId={channel.id} />
  </form>;
}

export function VoiceConflict({ nonce, target, close }: { nonce: string; target: Channel; close(): void }) {
  const draft = useVoiceDraft(s => s.draft);
  const channel = useChannel(draft?.session.id);
  const guild = useGuild(channel?.guild_id);
  useUserStore(s => s.v);
  if (!draft || draft.session.nonce !== nonce || draft.phase !== "recorded" || !channel) return null;
  const source = getForumParent(channel) ?? channel;
  const users = (channel.recipient_ids ?? channel.recipients?.map(user => user.id) ?? []).flatMap(id => getUser(id) ?? []);
  const name = guild ? source.name : privateChannelName(channel, users, getFriendNickname);
  const icon = guild ? guildIconURL({ id: guild.id, icon: guild.icon }, 32) : channel.type === ChannelType.DM && users[0] ?
    userAvatarURL(users[0], false, 32) : channelIconURL(channel, 32);
  const subtitle = channel.type === ChannelType.GROUP_DM ? t("8o9Emp") : channel.type === ChannelType.DM ?
    tx("UlsYSN", { recipientName: name, recipientHook: (children, key) => <strong key={key}>{children}</strong> }) :
    tx("hjBbhU", { destinationName: name, destinationHook: (children, key) => <strong className="voiceDestinationName" key={key}>
      <ChannelIcon channel={source} /> {children}</strong> });
  function goBack() {
    close();
    const current = useVoiceDraft.getState().draft;
    if (current?.session.nonce !== nonce) return;
    const previous = getChannel(current.session.id);
    if (previous) navigate(channelPath(previous.guild_id ?? null, previous.id));
  }
  return <Modal title={t("YeUur2")} subtitle={subtitle} onClose={close} size="small" className="voiceConflict" footer={<>
    <Button variant="secondary" autoFocus onClick={goBack}>{t("h7tN5I")}</Button>
    <Button variant="danger" onClick={() => { discardVoice(draft); close(); }}>{t("IQrVoF")}</Button>
  </>}>
    {(!guild || guild.id !== target.guild_id) && <button className="voiceDestination" type="button" onClick={goBack} aria-label={t("h7tN5I")}>
      {icon && <img alt="" width={32} height={32} src={icon} />}
      <span className="voiceDestinationText"><strong className="body-md/semibold">{guild?.name ?? name}</strong>
        <span className="body-xs/medium">{guild ? <><ChannelIcon channel={source} /> {name}</> : users.map(user => user.username).join(", ")}</span>
      </span>
    </button>}
  </Modal>;
}
