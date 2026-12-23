import { useEffect, useId, useMemo, useState } from "react";
import { Button, Modal, Text } from "@/components/common";
import { ChannelType, type Channel, type ForwardOnly, type Message } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { SendMessageIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import {
  getChannel, getDraft, getMessage, setDraft, useChannel, useChannelStore, useCurrentUser, useDraftStore, useGuildSettings,
  useGuildStore, useMemberStore, useMessage, useReadStateStore, useRelationshipStore, useUserStore,
} from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { EditInput } from "@/views/composer/EditInput";
import { openModal } from "@/views/menus/shared";
import { MAX_DESTINATIONS, planForwards, sendForwards, type ForwardBatch } from "./forwardBatch";
import { canForward, currentForward, forwardDestinations, forwardIssue, slowmode } from "./forwarding";
import { ForwardPicker } from "./ForwardPicker";
import { ForwardPreview } from "./ForwardPreview";
import "./forwardMessage.css";

interface ForwardProps {
  message: Message;
  channel: Channel;
  only?: ForwardOnly;
  onClose(): void;
  drafts: Map<string, string>;
  cached: boolean;
}

export function openForwardMessage(message: Message, channel: Channel, only?: ForwardOnly): void {
  const { drafts } = useDraftStore.getState();
  const cached = getMessage(channel.id, message.id) != null;
  openModal((close) => <ForwardMessage message={message} channel={channel} drafts={drafts} cached={cached} only={only} onClose={close} />);
}

export function useDestinations(channel: Channel | null, privateOnly = false, accept?: (channel: Channel) => boolean) {
  const channels = useChannelStore((s) => s.v);
  const guilds = useGuildStore((s) => s.v);
  const members = useMemberStore((s) => s.v);
  const users = useUserStore((s) => s.v);
  const relationships = useRelationshipStore((s) => s.v);
  const reads = useReadStateStore((s) => s.v);
  const dmSettings = useGuildSettings(null);
  return useMemo(() => forwardDestinations(channel, privateOnly, accept), [channel, privateOnly, accept, channels, guilds, members, users, relationships, reads, dmSettings]);
}

export const noDestination: Channel = { id: "1", type: ChannelType.DM };

function FailedDestinations({ batch }: { batch: ForwardBatch }) {
  return <div role="alert" className="forwardFailures">
    <Text variant="body-md/medium" color="text-feedback-critical">{t("cn9vFb", { count: batch.pending.length })}</Text>
    {batch.pending.map(({ destination, comment }) => <Text key={destination.id} variant="body-md/normal">
      {destination.name}{destination.guild && ` (${destination.guild})`}: {t(comment ? "LdlH2M" : "/OPIaM")}
    </Text>)}
  </div>;
}

function ForwardMessage({ message, channel, only, onClose, drafts, cached }: ForwardProps) {
  const draftKey = `forward:${channel.id}`;
  const [comment, setComment] = useState(() => getDraft(draftKey));
  const [ids, setIds] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState<ForwardBatch>();
  const description = useId();
  const source = useChannel(channel.id);
  const current = useMessage(channel.id, message.id);
  const sameSession = useDraftStore((state) => state.drafts === drafts);
  const permitted = useAccess(() => canForward(current ?? message));
  const parts = sameSession && permitted && (!cached || current) ? currentForward(message, only) : undefined;
  const active = !!source && !!parts;
  const destinations = useDestinations(source ?? channel);
  const max = messageLengthLimit(useCurrentUser()?.premium_type);
  useEffect(() => { if (!active) onClose(); }, [active, onClose]);
  if (!source || !parts) return null;
  const selected = ids.flatMap((id) => destinations.find((row) => row.id === id) ?? []);
  const limited = selected.filter((row) => row.channel && slowmode(row.channel));
  const count = selected.length;
  const disabled = !count || comment.length > max || selected.some((row) => forwardIssue(source, parts, row.channel));
  async function send() {
    if (pending || (!retry && disabled) || useDraftStore.getState().drafts !== drafts) return;
    const batch = retry ?? planForwards(message, selected, comment, only);
    setPending(true);
    const id = await sendForwards(batch);
    if (!batch.active() || useDraftStore.getState().drafts !== drafts) return onClose();
    if (batch.pending.length) {
      setPending(false);
      setRetry(batch);
      return;
    }
    setDraft(draftKey, "");
    onClose();
    showToast(t("kwmYkt"), { kind: "success" });
    const target = getChannel(id);
    if (target) navigate(channelPath(target.guild_id ?? null, target.id));
  }
  const submit = () => void send();
  return <Modal title={t(retry ? "/OPIaM" : "+SkRRj")} onClose={onClose} dismissable={!pending} className="forwardMessageModal"
    subtitle={!retry && (count === MAX_DESTINATIONS ? t("3Fbkir", { count }) : t("VA+btJ"))}
    footer={<>
      {!retry && <EditInput channel={selected.find((row) => row.channel)?.channel ?? noDestination} mode="forward" value={comment}
        onChange={(value) => { setComment(value); setDraft(draftKey, value); }} max={max} disabled={pending} submit={submit} cancel={onClose} />}
      <Button icon={SendMessageIcon} iconPosition="end" aria-describedby={!retry && count ? description : undefined}
        disabled={pending || (!retry && disabled)} submitting={pending} onClick={submit}>
        {retry ? t("w3ND8L") : count > 1 ? t("jWtYUm", { count }) : t("TXNS7S")}
      </Button>
    </>}>
    {retry ? <FailedDestinations batch={retry} /> : <>
      <span className="hiddenVisually" id={description}>{t("5X5Oe2", { names: selected.map((row) => row.name).join(", ") })}</span>
      <div inert={pending}><ForwardPicker excludeId={source.id} issueFor={(row) => forwardIssue(source, parts, row.channel)}
        destinations={destinations} selected={selected} onChange={setIds} /></div>
      <ForwardPreview message={current ?? message} parts={parts} partial={!!only} />
      {limited.length > 0 && comment.trim() && <Text role="status" variant="body-sm/normal" color="text-feedback-warning">
        {t("xJFpij", { count: limited.length, channelNames: limited.map((row) => row.name).join(", ") })}
      </Text>}
    </>}
  </Modal>;
}
