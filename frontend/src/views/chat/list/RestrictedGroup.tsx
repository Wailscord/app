import { Fragment, useId, useLayoutEffect, useState, type ReactNode } from "react";
import { cx } from "@/components/common";
import type { Message } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChatXIcon, DenyIcon, EyeSlashIcon, GameControllerIcon } from "@/icons";
import { getChannel, getMember } from "@/stores";
import { displayName } from "@/utils";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import type { MessageItem, RestrictedItem } from "../grouping";
import { restrictionText } from "../restrictions";
import { MessageDivider } from "./MessageDivider";

const icons = { blocked: DenyIcon, ignored: EyeSlashIcon, suspended: ChatXIcon, spam: ChatXIcon, unlinked: GameControllerIcon };

function unlinkedText(messages: MessageItem[]) {
  const authors = [...new Map(messages.map(({ message }) => [message.author.id, message])).values()];
  const guildId = getChannel(messages[0].message.channel_id)?.guild_id;
  const name = ({ author }: Message) => displayName(author, getMember(guildId, author.id));
  const profile = (message: Message | undefined) => (children: ReactNode, key: string) => message &&
    <button key={key} type="button" className="revealMessages" onClick={() => openUserProfileModal(message.author.id, guildId ?? undefined)}>{children}</button>;
  const [first, second] = authors;
  const people = { a: name(first), aHook: profile(first) };
  if (!second) return tx("eyrHuJ", { ...people, count: messages.length });
  const both = { ...people, b: name(second), bHook: profile(second) };
  return authors.length === 2 ? tx("RjbAw/", both) : tx("YDqd/d", { ...both, count: authors.length - 2 });
}

export function RestrictedGroup({ group, compact, jump, renderMessage }: {
  group: RestrictedItem;
  compact: boolean;
  jump: boolean;
  renderMessage: (item: MessageItem, revealed: boolean) => ReactNode;
}) {
  const { reason, messages, unread } = group;
  const [open, setOpen] = useState(false);
  const label = useId();
  const canReveal = reason !== "suspended";
  const expanded = canReveal && (open || jump);
  useLayoutEffect(() => { if (jump && canReveal) setOpen(true); }, [jump, canReveal]);
  const Icon = icons[reason];
  const first = messages[0].message;
  const before = !expanded || unread?.unreadId === first.id;
  return <>
    {before && unread && <MessageDivider item={unread} beforeGroup={false} />}
    <li className={cx("messageListItem", expanded && "revealedGroup")} id={expanded ? undefined : `chat-messages-${first.channel_id}-${first.id}`}>
      <div className={cx("chatMessage systemMessage restrictedMessages", reason === "suspended" && "suspendedMessages", compact ? "compact" : "cozy")} role="group">
        <div className="systemMessageContainer">
          <span className="iconContainer" aria-hidden><Icon size={reason === "suspended" ? "sm" : "xs"} /></span>
          <span className="systemMessageContent" id={label}>{reason === "unlinked" ? unlinkedText(messages) : restrictionText(reason, messages.length)}</span>
          {canReveal && <> {"\u2014"} <button type="button" className="revealMessages" aria-expanded={expanded}
            aria-describedby={label} onClick={() => setOpen(!expanded)}>{t(expanded ? "fgq1gs" : "XJuakA")}</button></>}
        </div>
      </div>
    </li>
    {expanded && messages.map((row) => <Fragment key={row.key}>
      {!before && unread?.unreadId === row.key && <MessageDivider item={unread} beforeGroup={row.groupId === row.key} />}
      {renderMessage(row, true)}
    </Fragment>)}
  </>;
}
