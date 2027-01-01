import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Modal, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { SendMessageIcon } from "@/icons";
import { useCurrentUser } from "@/stores/user";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { EditInput } from "@/views/composer/EditInput";
import { noDestination, useDestinations } from "./ForwardMessage";
import { ForwardPicker } from "./ForwardPicker";
import type { Destination } from "./forwarding";
import { sameAudience, sendCardShare, type CardShare } from "./cardDelivery";

interface Props {
  title: string;
  subtitle?: string;
  preview?: ReactNode;
  actions?: ReactNode;
  eligible?(row: Destination): boolean;
  onDelivered?(channelId: string): void;
  close(): void;
  plan(rows: Destination[], comment: string, cancelled: () => boolean): CardShare | undefined;
}

export function ShareCard({ title, subtitle, preview, actions, close, plan, eligible, onDelivered }: Props) {
  const [picked, setPicked] = useState<Destination[]>([]);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState<CardShare>();
  const cancelled = useRef(false);
  const busy = useRef(false);
  const description = useId();
  const all = useDestinations(null);
  const destinations = eligible ? all.filter(eligible) : all;
  const selected = picked.filter(previous => destinations.some(row => row.id === previous.id &&
    (row.channel ? sameAudience(previous, row.channel) : previous.user?.id === row.user?.id)));
  const max = messageLengthLimit(useCurrentUser()?.premium_type);
  const disabled = !retry && (!selected.length || picked.length !== selected.length || comment.length > max);
  useLayoutEffect(() => {
    cancelled.current = false;
    return () => { cancelled.current = true; };
  }, []);
  async function submit() {
    if (busy.current || disabled || cancelled.current) return;
    const batch = retry ?? plan(selected, comment, () => cancelled.current);
    if (!batch) return;
    busy.current = true;
    setSending(true);
    await sendCardShare(batch);
    if (cancelled.current) return;
    if (!batch.active()) return close();
    if (batch.pending.length) {
      busy.current = false;
      setSending(false);
      setRetry(batch);
      return;
    }
    close();
    if (batch.delivered.size === 1 && onDelivered) batch.delivered.forEach(id => onDelivered(id));
    showToast(t("fjcCk5"), { kind: "success" });
  }
  return <Modal title={retry ? t("dA1gbw") : title} subtitle={retry ? undefined : subtitle} className="forwardMessageModal" onClose={close}
    dismissable={!sending} onClosing={() => { cancelled.current = true; }} footer={<>
      {!retry && <EditInput channel={selected.find(row => row.channel)?.channel ?? noDestination} mode="forward" value={comment}
        onChange={setComment} max={max} disabled={sending} submit={submit} cancel={close} />}
      {!retry && actions}
      <Button icon={SendMessageIcon} iconPosition="end" aria-describedby={!retry && selected.length ? description : undefined}
        disabled={disabled || sending} submitting={sending} onClick={submit}>
        {retry ? t("w3ND8L") : selected.length > 1 ? t("jWtYUm", { count: selected.length }) : t("TXNS7S")}
      </Button>
    </>}>
    {retry ? <div role="alert" className="forwardFailures">
      {retry.pending.map(({ destination }) => <Text key={destination.id} variant="body-md/normal">
        {destination.name}{destination.guild && ` (${destination.guild})`}: {t("Q0x94X")}
      </Text>)}
    </div> : <>
      <span className="hiddenVisually" id={description}>{t("5X5Oe2", { names: selected.map(row => row.name).join(", ") })}</span>
      <div inert={sending}><ForwardPicker destinations={destinations} selected={selected} onChange={ids => setPicked(ids.flatMap(id =>
        selected.find(row => row.id === id) ?? destinations.find(row => row.id === id) ?? []))} /></div>
      {preview}
    </>}
  </Modal>;
}
