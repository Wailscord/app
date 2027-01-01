import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type SyntheticEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { Clickable, Text, Tooltip, type MenuPosition } from "@/components/common";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { t } from "@/i18n";
import { AtIcon, ChatIcon, ClipsIcon, DenyIcon, EyeSlashIcon, FolderIcon } from "@/icons";
import { MarkdownHighlight, type MarkdownProps } from "@/markdown";
import { safeURL } from "@/utils/externalURL";
import { getChannel, isAgeRestrictedChannel, isForumPost, useGuild, useRelationshipStore } from "@/stores";
import { searchHitChannel } from "@/stores/actions/channels";
import { useAccess } from "@/stores/channelAccess";
import { SearchMessageMenu } from "@/views/chat/MessageContextMenu";
import { asksBeforePin, changeMessage, MessageConfirmation, type MessageChange } from "@/views/chat/message/dialogs";
import { MessagePreview } from "@/views/chat/MessagePreview";
import { animatedImage, gifVideo } from "@/views/chat/accessories/postedGif";
import type { Gif } from "@/views/expression/gifs";
import { messageRestriction } from "@/views/chat/restrictions";
import { ChannelIcon } from "@/views/guilds/ChannelIcon";
import type { SearchPanel } from "./DMSearchScope";
import { conversationName, searchResultParent } from "./resolver";

interface Group {
  channelId: string;
  start: number;
  hits: Message[];
}

function groupResults(hits: Message[], expanded: boolean) {
  const groups: Group[] = [];
  let blocked = 0, ignored = 0, index = 0;
  for (const hit of hits) {
    const reason = messageRestriction(hit);
    if (reason === "blocked") blocked++;
    if (reason === "ignored") ignored++;
    if (!expanded && (reason === "blocked" || reason === "ignored")) continue;
    let group = groups.at(-1);
    if (group?.channelId !== hit.channel_id) {
      group = { channelId: hit.channel_id, start: index, hits: [] };
      groups.push(group);
    }
    group.hits.push(hit);
    index++;
  }
  return { groups, blocked, ignored };
}

interface ListProps {
  hits: Message[];
  search: Pick<SearchPanel, "scope" | "id">;
  highlightText?: MarkdownProps["highlightText"];
  total: number;
  offset: number;
  jump: (hit: Message, destinationChannelId?: string) => void;
}

function RestrictedResults({ blocked, ignored, expanded, toggle }: {
  blocked: number; ignored: number; expanded: boolean; toggle: () => void;
}) {
  const notice = useRef<HTMLDivElement>(null);
  const scroll = useRef(false);
  useLayoutEffect(() => {
    if (scroll.current) notice.current?.scrollIntoView({ block: "end" });
    scroll.current = false;
  }, [expanded]);
  const label = blocked && ignored ? (expanded ? "OvJs9w" : "EJHRcV")
    : blocked ? (expanded ? "n/1QFS" : "HTE8JP") : (expanded ? "ypezTA" : "e7f8r9");
  const Icon = blocked ? DenyIcon : EyeSlashIcon;
  return <Clickable ref={notice} className="searchRestrictedResults" aria-expanded={expanded} onClick={() => {
    scroll.current = true;
    toggle();
  }}>
    <Icon size="lg" aria-hidden />{t(label, { count: blocked + ignored })}
  </Clickable>;
}

function jumpFromRow(event: MouseEvent, hit: Message, jump: ListProps["jump"]) {
  if (event.defaultPrevented || window.getSelection()?.isCollapsed === false) return;
  const target = event.target;
  if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
  if (target.closest('a, button, [role="button"], [role="slider"], input, select, textarea, video, audio, img:not([aria-hidden="true"])')) return;
  jump(hit);
}

function navigateHits(event: KeyboardEvent<HTMLLIElement>, hit: Message, jump: ListProps["jump"]) {
  if (event.defaultPrevented || event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const { key, currentTarget: row } = event;
  if (key === "Enter") jump(hit);
  else if (key === "ArrowUp" || key === "ArrowDown" || key === "Home" || key === "End") {
    const rows = row.closest(".searchResultList")?.querySelectorAll<HTMLElement>(".searchResult");
    if (!rows) return;
    const index = Array.prototype.indexOf.call(rows, row);
    const next = key === "Home" ? 0 : key === "End" ? rows.length - 1 : index + (key === "ArrowDown" ? 1 : -1);
    rows[next]?.focus();
  } else return;
  event.preventDefault();
  event.stopPropagation();
}

function ChannelHeading({ channel, parent, name, jump, highlightText }: {
  channel: Channel; parent?: Channel; name: string; jump: (id: string) => void; highlightText?: MarkdownProps["highlightText"];
}) {
  const guild = useGuild(channel.guild_id);
  const [clipped, setClipped] = useState(false);
  const measure = (event: SyntheticEvent<HTMLDivElement>) => {
    const title = event.currentTarget.lastElementChild;
    setClipped(!!title && title.scrollWidth > title.clientWidth);
  };
  const Icon = !channel.guild_id ? AtIcon : channel.type === ChannelType.MEDIA_THREAD ? ClipsIcon :
    !isAgeRestrictedChannel(channel) && isForumPost(channel, parent) ? ChatIcon : null;
  const category = parent?.type === ChannelType.GUILD_CATEGORY;
  const location = parent && <>
    {category ? <FolderIcon size="xxs" /> : <ChannelIcon channel={parent} guild={guild} />}
    <Text variant="body-xs/medium" lineClamp={1}>{parent.name}</Text>
  </>;
  return <div className="channelName">
    <Tooltip text={name} shouldShow={clipped} labelChild={false}>
      <Clickable className="channelDestination" onClick={() => jump(channel.id)} onMouseEnter={measure} onFocus={measure}>
        {Icon ? <Icon size="xs" /> : <ChannelIcon channel={channel} guild={guild} />}
        <Text variant="body-md/medium" color="text-strong" lineClamp={1}>{highlightText ? highlightText(name) : name}</Text>
      </Clickable>
    </Tooltip>
    {parent && (category ? <div className="parentChannelName">{location}</div> :
      <Clickable className="parentChannelName" onClick={() => jump(parent.id)}>{location}</Clickable>)}
  </div>;
}

interface HitMenu {
  hit: Message;
  position: MenuPosition;
  selection: string;
  content: HTMLElement | null;
  link?: string;
  gif?: Gif;
  change?: MessageChange;
}

function selectedText(row: Element) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !row.contains(selection.anchorNode) || !row.contains(selection.focusNode)) return "";
  const range = selection.getRangeAt(0);
  for (const hidden of row.querySelectorAll(".spoilerContent.hidden")) {
    if (range.intersectsNode(hidden)) return "";
  }
  return selection.toString();
}

function hitLink(target: Element, media?: string) {
  if (target.closest(".spoilerContent.hidden")) return;
  const anchor = target.closest<HTMLAnchorElement>("a[data-content-link]");
  if (anchor) return anchor.href;
  const src = media ?? (target instanceof HTMLImageElement ? target.getAttribute("src") : null);
  if (!src) return;
  const url = safeURL(media ? src : src.replace(/^\/dmedia\/(cdn\.discordapp\.com|media\.discordapp\.net)\//, "https://$1/"));
  if (url?.protocol === "https:" && !url.username && !url.password) return url.href;
}

function SearchGroup({ group, total, offset, expanded, highlightText, jump }: Pick<ListProps, "total" | "offset" | "highlightText" | "jump"> & { group: Group; expanded: boolean }) {
  const channel = useAccess(() => getChannel(group.channelId));
  const parent = useAccess(() => channel && searchResultParent(channel));
  const [menu, setMenu] = useState<HitMenu>();
  const visible = useRef<Message[] | null>(null);
  useLayoutEffect(() => {
    visible.current = group.hits;
    return () => { visible.current = null; };
  }, [group.hits]);
  if (!channel) return null;
  const name = conversationName(channel);
  if (menu && (!group.hits.includes(menu.hit) || messageRestriction(menu.hit) === "suspended")) setMenu(undefined);
  const change = menu?.change;
  const close = () => setMenu((current) => current === menu ? undefined : current);
  function open(event: MouseEvent, hit: Message, media?: string) {
    const target = event.target;
    if (event.defaultPrevented || !(target instanceof Element) || !event.currentTarget.contains(target)) return;
    const row = target.closest(".searchResult");
    if (!row || target.closest(".restrictedPreview, .jumpButton") || messageRestriction(hit) === "suspended") return;
    event.preventDefault();
    event.stopPropagation();
    let gif: Gif | undefined;
    if (media) {
      const file = hit.attachments.find((entry) => entry.url === media);
      const embed = hit.embeds.find((entry) => entry.type === "gifv" && (entry.video?.url === media || entry.image?.url === media));
      gif = file ? animatedImage(file) : embed ? gifVideo(embed) : undefined;
    }
    setMenu({ hit, position: { x: event.clientX, y: event.clientY }, selection: selectedText(row), content: row.querySelector(".messageContent"), link: hitLink(target, media), gif });
  }
  return <section className="searchResultGroup" aria-label={parent ? `${name}, ${parent.name}` : name}>
    <ChannelHeading channel={channel} parent={parent} name={name} highlightText={highlightText} jump={(id) => jump(group.hits[0], id)} />
    <ul>
      {group.hits.map((hit, i) => <li className="searchResult" key={hit.id} tabIndex={0} aria-posinset={offset + group.start + i + 1} aria-setsize={total}
        onKeyDown={(event) => navigateHits(event, hit, jump)} onClick={(event) => jumpFromRow(event, hit, jump)}
        onContextMenu={(event) => open(event, hit)}>
        <MessagePreview message={hit} channel={channel} rich cozy revealSearchHit={expanded} onMediaMenu={(event, url) => open(event, hit, url)}
          resolve={() => visible.current?.includes(hit) ? hit : undefined} />
        <button type="button" className="jumpButton" onClick={() => jump(hit)}>{t("k5WiPf")}</button>
      </li>)}
    </ul>
    {menu && (change
      ? <MessageConfirmation message={menu.hit} channel={channel} change={change} hint onClose={close}
          onConfirm={() => changeMessage(menu.hit, change)} />
      : <SearchMessageMenu message={menu.hit} channel={channel} position={menu.position} selection={menu.selection} content={menu.content} link={menu.link} gif={menu.gif}
          resolve={() => visible.current?.includes(menu.hit) ? menu.hit : undefined}
          confirm={(change) => {
            if (change !== "pin" || asksBeforePin(menu.hit)) return setMenu({ ...menu, change });
            void changeMessage(menu.hit, change);
            close();
          }} onClose={close} />)}
  </section>;
}

export function SearchResultList({ hits, search, total, offset, highlightText, jump }: ListProps) {
  const accessible = useShallow((page: Message[]) => page.filter((hit) => searchHitChannel(hit, search) != null));
  const visible = useAccess(() => accessible(hits));
  const relationships = useRelationshipStore((s) => s.v);
  const [disclosure, setDisclosure] = useState<{ ids: string[]; relationships: number }>();
  const expanded = disclosure?.relationships === relationships && disclosure.ids.length === visible.length &&
    visible.every((hit, i) => hit.id === disclosure.ids[i]);
  const [alternate] = useState(() => Math.random() < 0.05);
  if (disclosure && !expanded) setDisclosure(undefined);
  if (!visible.length) return <div className="searchStatus" role="status"><Text>{t(alternate ? "VrK/2R" : "V6nAfF")}</Text></div>;
  const { groups, blocked, ignored } = groupResults(visible, expanded);
  return <div className="searchResultList">
    <MarkdownHighlight value={highlightText}>
      {groups.map((group) => <SearchGroup key={group.hits[0].id} group={group} total={total} offset={offset} expanded={expanded} highlightText={highlightText} jump={jump} />)}
    </MarkdownHighlight>
    {blocked + ignored > 0 && <RestrictedResults blocked={blocked} ignored={ignored} expanded={expanded}
      toggle={() => setDisclosure(expanded ? undefined : { ids: visible.map((hit) => hit.id), relationships })} />}
  </div>;
}
