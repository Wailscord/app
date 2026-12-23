import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { ContextMenu, Popout, Scroller, Spinner, Tooltip, cx, useEscapeLayer, useRestoreFocus } from "@/components/common";
import type { Channel, Message } from "@/discord/types";
import { LinkIcon, MaximizeIcon, MinimizeIcon, MoreHorizontalIcon } from "@/icons";
import { t } from "@/i18n";
import { channelPath } from "@/router";
import { retryConversation, type ChannelConversation } from "@/stores/conversations";
import { useRelationshipStore } from "@/stores/relationship";
import { copyText } from "@/views/menus/shared";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { startsNewGroup } from "../grouping";
import { MessagePreview } from "../MessagePreview";
import { PrivateMessageHistory } from "../message/privateHistory";
import { focusMessages } from "./presentation";
import "./focus.css";

interface BannerProps {
  row: ChannelConversation;
  expanded?: boolean;
  onToggle(): void;
}

export function ConversationBanner({ row, expanded, onToggle }: BannerProps) {
  const hideInvites = useStreamerMode(hideInstantInvites);
  const title = hideInvites ? redactInvites(row.title) : row.title;
  const ToggleIcon = expanded ? MinimizeIcon : MaximizeIcon;
  const copy = () => {
    const path = channelPath(row.guildId, row.channelId, row.startId);
    copyText(`https://discord.com${path}?conversation_id=${row.id}`, t("L/PwZf"));
  };
  return <div className={cx("conversationBanner", !expanded && "conversationInline")}>
    <span className="conversationTitle body-md/semibold" dir="auto">{title}</span>
    {expanded && typeof navigator.clipboard?.writeText === "function" && <Popout position="bottom" align="right" renderPopout={({ closePopout }) =>
      <ContextMenu aria-label={t("DEoVWZ")} onClose={closePopout} items={[
        { type: "item", id: "copy-link", icon: LinkIcon, label: t("WqhZss"), action: copy },
      ]} />}>
      <button type="button" className="wc-focus-ring" aria-label={t("6Ic4Ev")} aria-haspopup="menu"><MoreHorizontalIcon size="refresh_sm" /></button>
    </Popout>}
    <Tooltip text={t(expanded ? "pDD8E1" : "o+pmGy")}>
      <button type="button" className="wc-focus-ring" aria-label={t(expanded ? "XaJ3qC" : "pU5Dut")} aria-expanded={!!expanded} onClick={onToggle}>
        <ToggleIcon size="refresh_sm" />
      </button>
    </Tooltip>
  </div>;
}

interface FocusProps {
  channel: Channel;
  row: ChannelConversation;
  history?: readonly Message[];
  target?: string;
  scroller: RefObject<HTMLDivElement | null>;
  collapse(): void;
  onJump(id: string): void;
}

function FocusStream({ channel, row, history, target, onJump }: Pick<FocusProps, "channel" | "row" | "history" | "target" | "onJump">) {
  const relationships = useRelationshipStore((s) => s.v);
  const messages = useMemo(() => focusMessages(row, history ?? []), [row, history, relationships]);
  const source = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    if (row.full && target && target !== row.startId) source.current?.scrollIntoView({ block: "center" });
  }, [target, row.full, row.startId]);
  let first: Message | undefined;
  return <>
    <ol aria-busy={!!row.loading} aria-label={t("fkY5+l")}>
      {messages.map((message) => {
        const start = !first || startsNewGroup(channel, first, message);
        if (start) first = message;
        const selected = target === message.id;
        return <li key={message.id} ref={selected ? source : undefined} className={cx("conversationMessage", start && "startsGroup")}>
          <MessagePreview channel={channel} message={message} className={selected && row.full ? "backgroundFlash" : undefined} groupStart={start} rich />
          <button type="button" className="conversationJump body-xs/semibold wc-focus-ring" aria-label={t("+TSRGD")} onClick={() => onJump(message.id)}>
            {t("k5WiPf")}
          </button>
        </li>;
      })}
    </ol>
    {row.loading ? <div className="conversationStatus" role="status" aria-label={t("pfChQr")}><Spinner /></div>
      : row.failed ? <div className="conversationStatus" role="alert">{t("1zUvlw")}
          <button className="wc-focus-ring" onClick={() => retryConversation(channel.id, row.id)}>{t("w3ND8L")}</button>
        </div>
      : !messages.length && <div className="conversationStatus">{t("SKWUaK")}</div>}
  </>;
}

export function ConversationFocus({ row, channel, history, target, scroller, collapse, onJump }: FocusProps) {
  const card = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const hideInvites = useStreamerMode(hideInstantInvites);
  useRestoreFocus(card);
  useEscapeLayer(collapse);
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view) return;
    const update = () => {
      view.parentElement?.style.setProperty("--conversation-scroll", String(Math.min(1, view.scrollTop / 16)));
      view.classList.toggle("moreBelow", view.scrollHeight - view.clientHeight - view.scrollTop > 5);
    };
    view.focus({ preventScroll: true });
    const observer = new ResizeObserver(update);
    observer.observe(view);
    if (list.current) observer.observe(list.current);
    view.addEventListener("scroll", update, { passive: true });
    return () => { observer.disconnect(); view.removeEventListener("scroll", update); };
  }, [scroller]);
  return <>
    <div className="conversationBackdrop" aria-hidden onClick={collapse} />
    <div className="conversationFocus" role="dialog" aria-label={hideInvites ? redactInvites(row.title) : row.title} ref={card}>
      <ConversationBanner row={row} expanded onToggle={collapse} />
      <div className="conversationBody">
        <Scroller ref={scroller} tabIndex={0} className="conversationScroll" aria-label={t("fkY5+l")}>
          <div className="conversationContents" ref={list}>
            <PrivateMessageHistory value>
              <FocusStream row={row} channel={channel} history={history} target={target} onJump={onJump} />
            </PrivateMessageHistory>
          </div>
        </Scroller>
        <span className="conversationFadeTop" aria-hidden /><span className="conversationFadeBottom" aria-hidden />
      </div>
    </div>
  </>;
}
