import { useLayoutEffect, useRef, useState } from "react";
import { Button, Scroller, Spinner, Text, Tooltip } from "@/components/common";
import type { Channel, Message } from "@/discord/types";
import { PinIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { MessagePreview } from "@/views/chat";
import { channelPath, navigate } from "@/router";
import { switchToOpenChannelTab } from "@/router/channelTabs";
import { can, getCurrentUserId, getSelectedChannelId, hasUnreadPins, useCan, useSelectedChannelId } from "@/stores";
import { ackPins, fetchPins } from "@/stores/actions";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { Permissions } from "@/utils";
import { asksBeforePin, unpin as removePin, UnpinConfirmation } from "@/views/chat/message/dialogs";
import { openModal } from "@/views/menus/shared";
import "./pins.css";

interface PinsProps {
  channel: Channel;
  onClose?: () => void;
}

interface PinTarget {
  channel: Channel;
  message: Message;
  remove: (messageId: string) => void;
}

function canUnpin(channel: Channel) {
  return canReadHistory(channel) && (channel.guild_id == null || can(Permissions.PIN_MESSAGES, channel));
}

function useUnpin({ channel, message, remove }: PinTarget) {
  const [pending, setPending] = useState(false);
  const live = useRef(false);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  const unpin = async () => {
    if (pending || !live.current || !canUnpin(channel)) return;
    setPending(true);
    try {
      await removePin(channel, message.id, () => canUnpin(channel), () => remove(message.id));
    } finally {
      if (live.current) setPending(false);
    }
  };
  return { unpin, pending };
}

function UnpinDialog({ target, account, selected, close }: {
  target: PinTarget; account: string | null; selected: string | null; close: () => void;
}) {
  const { channel, message } = target;
  const allowed = useAccess(() => getCurrentUserId() === account && canUnpin(channel));
  const active = useSelectedChannelId() === selected && allowed;
  const { unpin } = useUnpin(target);
  useLayoutEffect(() => { if (!active) close(); }, [active, close]);
  if (!active) return null;
  return (
    <UnpinConfirmation message={message} channel={channel} onClose={close} onConfirm={unpin} />
  );
}

function UnpinButton({ target, onClose }: { target: PinTarget; onClose?: () => void }) {
  const { unpin, pending } = useUnpin(target);
  return (
    <Tooltip text={t("Bse+F/")}>
      <Button variant="secondary" size="small" icon={XSmallIcon} aria-label={t("Bse+F/")} submitting={pending} onClick={(e) => {
        if (e.shiftKey || !asksBeforePin(target.message)) return void unpin();
        if (!canUnpin(target.channel)) return;
        const account = getCurrentUserId();
        const selected = getSelectedChannelId();
        openModal((close) => <UnpinDialog target={target} account={account} selected={selected} close={close} />);
        onClose?.();
      }} />
    </Tooltip>
  );
}

export function PinsPopout({ channel, onClose }: PinsProps) {
  const account = useAccess(() => canReadHistory(channel) ? getCurrentUserId() : null);
  return (
    <div className="pinsPopout messagesPopoutWrap" aria-label={t("mp1N/2")}>
      <header className="header"><div className="titleContainer"><PinIcon color="var(--interactive-text-default)" /><Text variant="body-lg/semibold" color="interactive-text-active">{t("mp1N/2")}</Text></div></header>
      {account == null
        ? <Text className="pinsNoAccess" role="status" color="text-subtle">{t("/YzI63")}</Text>
        : <PinList key={`${account}:${channel.id}`} channel={channel} onClose={onClose} />}
    </div>
  );
}

function PinList({ channel, onClose }: PinsProps) {
  const manage = useCan(Permissions.PIN_MESSAGES, channel) || channel.guild_id == null;
  const [pins, setPins] = useState<Message[]>([]);
  const [before, setBefore] = useState<string>();
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const seen = useRef<Set<string> | null>(null);
  useLayoutEffect(() => () => { seen.current = null; }, []);

  useLayoutEffect(() => {
    if (status !== "loading") return;
    let live = true;
    const current = () => live && canReadHistory(channel);
    const load = async () => {
      if (!current()) return;
      let page;
      try {
        page = await fetchPins(channel.id, before);
      } catch {
        if (current()) setStatus("failed");
        return;
      }
      if (!current()) return;
      const ids = seen.current ??= new Set<string>();
      const additions: Message[] = [];
      for (const { message } of page.items) {
        if (message.channel_id !== channel.id || ids.has(message.id)) continue;
        ids.add(message.id);
        additions.push(message);
      }
      if (additions.length) setPins((prev) => prev.length ? prev.concat(additions) : additions);
      const cursor = page.items.at(-1)?.pinned_at;
      setBefore(page.has_more && cursor !== before ? cursor : undefined);
      setStatus("ready");
      if (before == null && hasUnreadPins(channel.id)) {
        void ackPins(channel.id).catch((e: unknown) => console.error("[pins] ack failed", e));
      }
    };
    queueMicrotask(() => void load());
    return () => { live = false; };
  }, [channel.id, before, status]);

  const remove = (messageId: string) => {
    if (seen.current?.has(messageId)) setPins((prev) => prev.filter((m) => m.id !== messageId));
  };
  const jump = (message: Message) => {
    if (!canReadHistory(channel)) return;
    switchToOpenChannelTab(channel.id);
    navigate(channelPath(channel.guild_id ?? null, channel.id, message.id));
    onClose?.();
  };
  const empty = status === "ready" && pins.length === 0 && before == null;
  return (
    <>
      <Scroller className="messagesPopout" type="thin" onScroll={({ currentTarget: node }) => {
        if (status === "ready" && before != null && node.scrollHeight - node.scrollTop - node.offsetHeight < 250) setStatus("loading");
      }}>
        {pins.map((message) => (
          <div className="messageGroupWrapper" key={message.id}>
            <MessagePreview message={message} channel={channel} rich cozy />
            <div className="actionButtons">
              <Button size="small" variant="secondary" onClick={() => jump(message)}>{t("k5WiPf")}</Button>
              {manage && <UnpinButton target={{ channel, message, remove }} onClose={onClose} />}
            </div>
          </div>
        ))}
        {status === "loading" && <div className={pins.length ? "loadingMore" : "loadingPlaceholder"}><Spinner /></div>}
        {empty && <div className="emptyPlaceholder"><div className="image" /><Text className="body" variant="body-md/medium" color="text-default">{t(channel.guild_id == null ? "rhqcbJ" : "fmyaWJ")}</Text></div>}
        {status === "failed" && <Text className="pinsError" color="text-feedback-critical" role="alert">{t("MmBKoa")}</Text>}
        {status !== "loading" && (before != null || status === "failed") && (
          <div className="hasMore"><Button fullWidth size="small" variant="secondary" onClick={() => setStatus("loading")}>{t(status === "failed" ? "w3ND8L" : "XBlaiC")}</Button></div>
        )}
      </Scroller>
      {empty && <footer className="footer">
        <Text className="pinsProtip" variant="body-sm/semibold" color="text-feedback-positive">{t("8tvIiN")}:</Text>
        <Text className="pinsProtip" variant="body-sm/normal" color="text-subtle">{t(channel.guild_id == null ? "3dLGAs" : "KTbRcg")}</Text>
      </footer>}
    </>
  );
}
