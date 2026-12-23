import { createContext, Fragment, lazy, Suspense, useContext, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import { Popout } from "@/components/common";
import type { MarkdownNode } from "./ast";
import { Code } from "./Code";
import { AttachmentLink, attachmentName } from "./AttachmentLink";
import { emojiImageURL } from "./emojiImage";
import { GameMention } from "./GameMention";
import { t, S } from "@/i18n";
import { ChannelListMagnifyingGlassIcon, LinkIcon, SignPostIcon } from "@/icons";
import { ChannelType } from "@/discord/types";
import { channelPath } from "@/router";
import { preventTabAutoscroll, tabClick } from "@/router/channelTabs";
import { getChannel, isPrivateChannel, useChannel } from "@/stores/channel";
import { useGuild, useRole } from "@/stores/guild";
import { useCan } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { ChannelIcon } from "@/views/guilds/ChannelIcon";
import { mentionIconName } from "@/views/guilds/channelNames";
import { contentLink, destination, openContentLink } from "./links";
import "./markup.css";
import { useMember } from "@/stores/member";
import { useRelationship } from "@/stores/relationship";
import { useUser } from "@/stores/user";
import { emojiURL } from "@/utils/cdn";
import { intToRgba } from "@/utils/colors";
import { TIMESTAMP_STYLES, fullTimestamp } from "@/utils/dates";
import { displayName } from "@/utils/names";
import { CommandMention } from "@/views/composer/CommandMention";
import { openInaccessibleLink } from "./inaccessibleLink";
import { containsInvite, hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";

const RolePopout = lazy(() => import("@/views/members/RolePopout"));

export interface MarkdownContext {
  guildId?: string | null;
  channelId?: string;
  revealSpoilers?: boolean;
  animateEmoji?: boolean;
  UnicodeEmoji?: ComponentType<{ node: Extract<MarkdownNode, { type: "emoji" }>; src: string; children: ReactNode }>;
  CustomEmoji?: ComponentType<{ node: Extract<MarkdownNode, { type: "customEmoji" }>; children: ReactNode }>;
  renderSound?: (node: Extract<MarkdownNode, { type: "soundboard" }>) => ReactNode;
  highlightText?: (text: string) => ReactNode;
  onMentionClick?: (userId: string, target: HTMLElement) => void;
  onLinkClick?: (url: string, masked: boolean, e: React.MouseEvent) => void;
}

function UserMention({ userId, ctx }: { userId: string; ctx: MarkdownContext }) {
  const user = useUser(userId);
  const member = useMember(ctx.guildId, userId);
  const relationship = useRelationship(userId);
  const name = user != null ? displayName(user, member, ctx.guildId == null ? relationship : null) : t(S.UNKNOWN_USER);
  return (
    <button className="mention wrapper interactive" type="button" onClick={(e) => {
      e.stopPropagation();
      if (!user) openInaccessibleLink("user");
      else if (ctx.onMentionClick) ctx.onMentionClick(userId, e.currentTarget);
      else openContentLink(`https://discord.com/users/${userId}`);
    }}>
      @{name}
    </button>
  );
}

function RoleMention({ roleId, ctx }: { roleId: string; ctx: MarkdownContext }) {
  const role = useRole(ctx.guildId, roleId);
  if (role == null) return <>@{t(S.UNKNOWN_ROLE)}</>;
  const color = role.colors?.primary_color ?? role.color;
  const style = color !== 0 ? { color: `#${color.toString(16).padStart(6, "0")}`, backgroundColor: intToRgba(color, 0.1) } : undefined;
  if (!ctx.guildId || !ctx.channelId) return <span className="mention wrapper roleMention" style={style}>@{role.name}</span>;
  return <RoleMembersPopout guildId={ctx.guildId} channelId={ctx.channelId} roleId={roleId} style={style}>@{role.name}</RoleMembersPopout>;
}

function RoleMembersPopout({ guildId, channelId, roleId, style, children }: { guildId: string; channelId: string; roleId: string; style?: CSSProperties; children: ReactNode }) {
  return <Popout position="right" align="top" renderPopout={() => <Suspense fallback={null}><RolePopout guildId={guildId} channelId={channelId} roleId={roleId} /></Suspense>}>
    <button type="button" className="mention wrapper interactive roleMention" style={style}>{children}</button>
  </Popout>;
}

function ChannelMention({ channelId }: { channelId: string }) {
  const channel = useChannel(channelId);
  const guild = useGuild(channel?.guild_id);
  const allowed = useCan(Permissions.VIEW_CHANNEL, channel);
  if (!channel || !allowed || isPrivateChannel(channel) || channel.type === ChannelType.GUILD_CATEGORY) {
    return <span className="channelMention wrapper">#{t(S.UNKNOWN_CHANNEL).toLowerCase()}</span>;
  }
  const path = channelPath(channel.guild_id ?? null, channelId);
  const openTab = (event: React.MouseEvent) => tabClick(event, path);
  return <button type="button" className="channelMention wrapper interactive"
    onMouseDown={preventTabAutoscroll} onClickCapture={openTab} onAuxClick={openTab}
    onClick={(event) => {
      event.stopPropagation();
      openContentLink(`https://discord.com${path}`);
    }}>
    <ChannelIcon channel={channel} guild={guild} label={mentionIconName(channel)} /><span className="name">{channel.name}</span>
  </button>;
}

const guildPages = {
  home: [S.STATIC_ROUTE_GUIDE, SignPostIcon, "VbpLyU"],
  guide: [S.STATIC_ROUTE_GUIDE, SignPostIcon, "VbpLyU"],
  browse: [S.STATIC_ROUTE_BROWSE, ChannelListMagnifyingGlassIcon, "et6wav"],
  customize: [S.STATIC_ROUTE_CUSTOMIZE, ChannelListMagnifyingGlassIcon, "et6wav"],
  "linked-roles": [S.STATIC_ROUTE_LINKED_ROLES, LinkIcon, "ghtnss"],
} as const;

function GuildMention({ id, itemId, guildId }: { id: string; itemId?: string; guildId?: string | null }) {
  const guild = useGuild(guildId);
  if (!Object.hasOwn(guildPages, id)) return null;
  const [label, Icon, iconLabel] = guildPages[id as keyof typeof guildPages];
  const content = <><Icon size="xs" aria-label={t(iconLabel)} />{t(label)}</>;
  if (!guild) return <span className="channelMention wrapper">{content}</span>;
  return <button type="button" className="channelMention wrapper interactive" onClick={(event) => {
    event.stopPropagation();
    openContentLink(`https://discord.com/channels/${guild.id}/${id}${itemId ? `/${itemId}` : ""}`);
  }}>{content}</button>;
}

function Spoiler({ children, revealed }: { children: ReactNode; revealed: boolean }) {
  const [opened, setOpened] = useState(false);
  const shown = opened || revealed;
  return (
    <span
      className={`spoilerContent ${shown ? "revealed" : "hidden"}`}
      aria-label={shown ? undefined : t(S.SPOILER)}
      role={shown ? "presentation" : "button"}
      tabIndex={shown ? undefined : 0}
      onClick={shown ? undefined : (e) => { e.preventDefault(); e.stopPropagation(); setOpened(true); }}
      onKeyDown={shown ? undefined : (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        setOpened(true);
      }}
    >
      <span className="spoilerInnerContainer" aria-hidden={!shown} inert={!shown}>
        {children}
      </span>
    </span>
  );
}

function Timestamp({ timestamp, format }: { timestamp: string; format: string }) {
  const date = new Date(Number(timestamp) * 1000);
  const fmt = TIMESTAMP_STYLES[format] ?? TIMESTAMP_STYLES.f;
  return (
    <span className="contentTimestamp" title={fullTimestamp(date)}>
      <span>{fmt(date)}</span>
    </span>
  );
}

function renderLink(n: Extract<MarkdownNode, { type: "link" }>, key: number, ctx: MarkdownContext, hideInvites: boolean) {
  if (hideInvites && containsInvite(n.target)) {
    return <span key={key} title={t("OrCp9h")}>[{t("qreV25")}]</span>;
  }
  const file = n.masked ? undefined : attachmentName(n.target);
  if (file) return <AttachmentLink key={key} url={n.target} name={file} />;
  const title = n.title ?? (n.masked ? n.target : undefined);
  const label = ctx.CustomEmoji ? { ...ctx, CustomEmoji: undefined, UnicodeEmoji: undefined } : ctx;
  const channelLink = !n.masked && n.target.startsWith("https://") && n.target.includes("/channels/");
  const follow = channelLink || ctx.onLinkClick ? (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (channelLink) {
      const target = destination(n.target);
      if (target?.kind === "channel" && target.channelId && !target.messageId && !target.threadId && !target.frameHash) {
        const channel = getChannel(target.channelId);
        if (channel && (channel.guild_id ?? null) === target.guildId && tabClick(event, channelPath(target.guildId, target.channelId))) return;
      }
    }
    ctx.onLinkClick?.(n.target, n.masked, event);
  } : undefined;
  return (
    <a
      key={key}
      className="anchor anchorUnderlineOnHover"
      title={hideInvites && title ? redactInvites(title) : title}
      {...contentLink(n.target, follow)}
    >
      {n.content.map((c, i) => renderNode(c, i, label, hideInvites))}
    </a>
  );
}

function renderText(content: string, ctx: MarkdownContext, hideInvites: boolean) {
  const text = hideInvites ? redactInvites(content) : content;
  return ctx.highlightText ? ctx.highlightText(text) : text;
}

function renderEmoji(n: Extract<MarkdownNode, { type: "emoji" }>, key: number, ctx: MarkdownContext) {
  const src = emojiImageURL(n.surrogate);
  if (src === "") return <Fragment key={key}>{n.surrogate}</Fragment>;
  const image = <img key={key} className={`emoji${n.jumboable === true ? " jumboable" : ""}`} src={src} alt={n.surrogate} draggable={false} aria-label={n.surrogate} data-type="emoji" data-name={n.name} />;
  return ctx.UnicodeEmoji ? <ctx.UnicodeEmoji key={key} node={n} src={src}>{image}</ctx.UnicodeEmoji> : image;
}

function renderCustomEmoji(n: Extract<MarkdownNode, { type: "customEmoji" }>, key: number, ctx: MarkdownContext) {
  const size = n.jumboable === true ? 96 : 48;
  const src = emojiURL(n.emojiId, n.animated && ctx.animateEmoji !== false, size);
  const image = <img key={key} className={`emoji${n.jumboable === true ? " jumboable" : ""}`} src={src} alt={n.name} draggable={false} aria-label={n.name} data-type="emoji" data-id={n.emojiId} data-name={n.name} />;
  return ctx.CustomEmoji ? <ctx.CustomEmoji key={`${key}:${n.emojiId}`} node={n}>{image}</ctx.CustomEmoji> : image;
}

function renderNode(n: MarkdownNode, key: number, ctx: MarkdownContext, hideInvites: boolean): ReactNode {
  const kids = (nodes: MarkdownNode[]) => nodes.map((c, i) => renderNode(c, i, ctx, hideInvites));
  switch (n.type) {
    case "text":
      return <Fragment key={key}>{renderText(n.content, ctx, hideInvites)}</Fragment>;
    case "strong":
      return <strong key={key}>{kids(n.content)}</strong>;
    case "em":
      return <em key={key}>{kids(n.content)}</em>;
    case "u":
      return <u key={key}>{kids(n.content)}</u>;
    case "s":
      return <s key={key}>{kids(n.content)}</s>;
    case "inlineCode":
      return <code key={key} className="inline">{renderText(n.content, ctx, hideInvites)}</code>;
    case "codeBlock":
      return (
        <pre key={key}>
          <Code className="hljs" text={hideInvites ? redactInvites(n.content) : n.content} language={n.lang} />
        </pre>
      );
    case "blockQuote":
      return (
        <div key={key} className="blockquoteContainer">
          <div className="blockquoteDivider" />
          <blockquote>{kids(n.content)}</blockquote>
        </div>
      );
    case "spoiler":
      return <Spoiler key={key} revealed={ctx.revealSpoilers === true}>{kids(n.content)}</Spoiler>;
    case "heading": {
      const H = n.level === 1 ? "h1" : n.level === 2 ? "h2" : "h3";
      return <H key={key}>{kids(n.content)}</H>;
    }
    case "subtext":
      return <small key={key}>{kids(n.content)}</small>;
    case "list": {
      const items = n.items.map((item, i) => <li key={i}>{kids(item)}</li>);
      return n.ordered ? <ol key={key} start={n.start}>{items}</ol> : <ul key={key}>{items}</ul>;
    }
    case "link":
      return renderLink(n, key, ctx, hideInvites);
    case "br":
    case "newline":
      return <br key={key} />;
    case "paragraph":
      return <Fragment key={key}>{kids(n.content)}</Fragment>;
    case "mention":
      return <UserMention key={key} userId={n.userId} ctx={ctx} />;
    case "everyone":
      return n.text === "@everyone" && ctx.guildId && ctx.channelId
        ? <RoleMembersPopout key={key} guildId={ctx.guildId} channelId={ctx.channelId} roleId={ctx.guildId}>{n.text}</RoleMembersPopout>
        : <span key={key} className="mention wrapper">{n.text}</span>;
    case "gameMention":
      return <GameMention key={key} gameId={n.gameId} />;
    case "roleMention":
      return <RoleMention key={key} roleId={n.roleId} ctx={ctx} />;
    case "channelMention":
      return <ChannelMention key={key} channelId={n.channelId} />;
    case "commandMention":
      return <CommandMention key={key} channelId={ctx.channelId} commandId={n.commandId} commandName={n.commandName} />;
    case "emoji":
      return renderEmoji(n, key, ctx);
    case "customEmoji":
      return renderCustomEmoji(n, key, ctx);
    case "soundboard":
      return <Fragment key={`${key}:${n.sound.guild_id}:${n.sound.sound_id}`}>
        {ctx.renderSound ? ctx.renderSound(n) : `<sound:${n.sound.guild_id}:${n.sound.sound_id}>`}
      </Fragment>;
    case "timestamp":
      return <Timestamp key={key} timestamp={n.timestamp} format={n.format} />;
    case "staticRouteLink":
      return <GuildMention key={key} guildId={ctx.guildId} id={n.id} itemId={n.itemId} />;
    case "silentPrefix":
      return null;
  }
}

export interface MarkdownProps extends MarkdownContext {
  nodes: MarkdownNode[];
}

export const MarkdownHighlight = createContext<MarkdownContext["highlightText"]>(undefined);

export function MarkdownNodes({ nodes, ...ctx }: MarkdownProps) {
  const hideInvites = useStreamerMode(hideInstantInvites);
  const highlightText = useContext(MarkdownHighlight);
  ctx.highlightText ??= highlightText;
  return <>{nodes.map((n, i) => renderNode(n, i, ctx, hideInvites))}</>;
}

export const Markdown = MarkdownNodes;
