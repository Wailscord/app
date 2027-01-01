import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Checkbox, Modal, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { useCan, useChannel } from "@/stores";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { canEndEvent, canStartEvent, endEvent, eventStage, sameEventDetails, startEvent, startWindow } from "@/stores/actions/eventLifecycle";
import { stageAgeRestricted } from "@/stores/actions/stage";
import { getVoiceSessionId, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { useAccess } from "@/stores/channelAccess";
import { currentOccurrenceId, eventStartAt } from "@/stores/eventRecurrence";
import { External, Scheduled, Stage, type ScheduledEvent } from "@/stores/events";
import { useStageStore } from "@/stores/stage";
import { Permissions } from "@/utils/permissions";
import { useCallURL } from "@/views/audio/calls";
import { joinStartedEvent, useGuildVoiceJoin } from "@/views/audio/GuildVoiceJoin";
import { useVoiceSession } from "@/views/audio/VoicePanel";
import type { EventControls } from "./EventActions";

function JoinEvent({ event, channel, close }: { event: ScheduledEvent; channel: Channel; close(): void }) {
  const url = useCallURL(channel);
  const stage = useStageStore(() => eventStage(event));
  function goToChannel() {
    navigate(channelPath(event.guild_id, channel.id));
    close();
  }
  const { active, button } = useGuildVoiceJoin(channel, stage?.id, { event, onJoin: close });
  if (!url || (event.entity_type === Stage && !stage)) return <Button size="small" disabled>{t("TVBCKZ")}</Button>;
  return active ? <Button size="small" variant="success" onClick={goToChannel}>{t("aW2YlJ")}</Button> : button;
}

function StartButton({ event, open, date }: EventControls) {
  const start = eventStartAt(event);
  const [now, wake] = useState(Date.now);
  useEffect(() => {
    if (start == null || !(start > now + startWindow)) return;
    const remaining = start - startWindow - Date.now();
    const timer = setTimeout(() => wake(Date.now()), Math.min(remaining, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [now, start]);
  const allowed = () => canStartEvent(event);
  useStageStore(allowed);
  if (!useAccess(allowed)) return null;
  return <Button size="small" onClick={() => open(date?.id, "start")}>{t("I0v0Qv")}</Button>;
}

export function EventButtons({ close, ...controls }: EventControls & { close(): void }) {
  const { event, date, open } = controls;
  const channel = useChannel(event.channel_id);
  const endExternal = useAccess(() => event.entity_type === External && canEndEvent(event));
  if (date?.canceled || date?.id !== currentOccurrenceId(event)) return null;
  if (event.status === Scheduled) return <StartButton {...controls} />;
  if (endExternal) return <Button variant="secondary" size="small" onClick={() => open(date?.id, "end")}>{t("qaYzPA")}</Button>;
  return channel && <JoinEvent event={event} channel={channel} close={close} />;
}

type ConfirmationProps = {
  event: ScheduledEvent;
  action: "start" | "end";
  onClose(): void;
  onSuccess(): void;
  children: ReactNode;
};

export function EventConfirmation({ event, action, onClose, onSuccess, children }: ConfirmationProps) {
  const starting = action === "start";
  const [original] = useState(event);
  const [stageId] = useState(() => eventStage(event)?.id);
  const channel = useChannel(event.channel_id);
  const restricted = useDataRestrictions(stageAgeRestricted);
  const canNotify = useCan(Permissions.MENTION_EVERYONE, channel) && event.entity_type === Stage;
  const [notify, setNotify] = useState(canNotify);
  const [join, setJoin] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const session = useVoiceSessionId();
  const { busy: inCall } = useVoiceSession(channel?.id ?? "");
  const canJoin = !!useCallURL(channel) && !!session && !inCall;
  const present = useRef(true);
  useEffect(() => {
    present.current = true;
    return () => { present.current = false; };
  }, []);
  const allowed = () => sameEventDetails(original, event) &&
    (starting ? canStartEvent(event, true) : canEndEvent(event) && original.entity_id === event.entity_id && eventStage(event)?.id === stageId);
  useStageStore(allowed);
  const available = useAccess(allowed);
  async function submit() {
    if (busy || !available || !present.current) return;
    setBusy(true);
    setError("");
    try {
      if (starting) {
        const active = await startEvent(original, canNotify && notify);
        if (active && channel && join && canJoin && present.current && session === getVoiceSessionId()) {
          const stage = eventStage(active);
          joinStartedEvent(channel, active, stage?.id);
        }
      } else {
        await endEvent(original);
      }
      onSuccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("+gWbn7"));
      setBusy(false);
    }
  }
  const subtitle = starting ? tx("UMajol", {
    privacyLevel: t(event.privacy_level === 1 ? "HhlaLP" : "GI3xXd"), privacyLevelHook: (label) => label,
  }) : t("bnDQ7E");
  return <Modal title={starting ? original.name : t("qaYzPA")} subtitle={subtitle} dismissable={!busy} onClosing={() => { present.current = false; }} onClose={onClose}
    footerInput={starting && canNotify && <Checkbox checked={notify} onChange={setNotify} disabled={busy}>{t("Pe+Pwp")}</Checkbox>} footer={<>
      {!starting && <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>}
      <Button variant={starting ? "success" : "danger"} disabled={!available || busy} submitting={busy} onClick={() => void submit()}>
        {t(starting ? "cK1GGY" : "mjB9pd")}
      </Button>
    </>}>
    <div className="events-stack">
      {children}
      {starting && event.entity_type === Stage && restricted && <Text role="status">{t("ZRQFAu")}</Text>}
      {starting && channel && canJoin && <Checkbox checked={join} onChange={setJoin} disabled={busy}>{t("T+DNAA", { channel: channel.name })}</Checkbox>}
      {!busy && (!available || error) && <Text role="alert" color="text-feedback-critical">{available ? error : t("RW4lJz")}</Text>}
    </div>
  </Modal>;
}
