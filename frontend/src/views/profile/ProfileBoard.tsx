import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefCallback } from "react";
import { ContextMenu, Heading, Popout, Text, Tooltip, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { canOpenGameProfile, gameIsRestricted, type ApplicationRecord, type GameRecord } from "@/discord/games";
import type { User } from "@/discord/types";
import { t, useLocale } from "@/i18n";
import { ChevronSmallLeftIcon, FlagIcon, FriendsIcon, MoreHorizontalIcon, QuoteIcon, RibbonIcon, ThumbsDownIcon, ThumbsUpIcon, XSmallIcon } from "@/icons";
import { isBlockedOrIgnored, useCurrentUser, useRelationship, useRelationshipStore, useUserStore } from "@/stores";
import { useGameRecord } from "@/stores/actions/statusGames";
import { useLurkingStore } from "@/stores/lurking";
import { displayName } from "@/utils";
import { ReportApp, ReportWidget } from "@/views/chat/message/ReportMessage";
import { openGameProfile } from "@/views/gameProfile/open";
import { openModal } from "@/views/menus/shared";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { boardGameAsset } from "./boardMedia";
import type { ProfileGame, ProfileWidget } from "./contentTypes";
import { BoardApplication, useBoardIdentities } from "./ProfileBoardApplication";
import { BoardClips } from "./ProfileBoardClips";
import { widgetName } from "./profileContent";
import { WidgetAttribution } from "./WidgetAttribution";
import "./profileBoard.css";

export const gameTags = {
  casual: [RibbonIcon, "xcFFv6"], intermediate: [RibbonIcon, "A/mIs/"], expert: [RibbonIcon, "RIOFc2"], better_than_you: [RibbonIcon, "jbIRBE"],
  obsessed: [ThumbsUpIcon, "isPJDu"], love_it: [ThumbsUpIcon, "1rN7BF"], kind_of_love_it: [ThumbsUpIcon, "bCBpVg"],
  kind_of_hate_it: [ThumbsDownIcon, "/WcmcP"], rage_quitting: [ThumbsDownIcon, "NXZ/MZ"],
  looking_for_group: [FriendsIcon, "DWWAAQ"], open_to_play: [FriendsIcon, "q30PoH"], looking_for_tips: [FriendsIcon, "KQDVvH"],
  open_to_teach: [FriendsIcon, "5HhQo+"], looking_to_discuss: [FriendsIcon, "GipOCq"],
} as const;

export function GameTags({ tags, onRemove, action }: { tags: string[]; onRemove?: (tag: string) => void; action?: ReactNode }) {
  const locale = useLocale();
  const list = useRef<HTMLDivElement>(null);
  const extra = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const known = tags.filter((tag): tag is keyof typeof gameTags => Object.hasOwn(gameTags, tag));
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const measure = () => {
      const limit = Math.min(296, node.clientWidth);
      const reserve = extra.current ? extra.current.offsetWidth + 4 : 0;
      let row = 1, used = 0, visible = 0;
      for (const tag of node.querySelectorAll("li")) {
        if (used && used + tag.offsetWidth > limit) { row++; used = 0; }
        if (row > 2 || (row === 2 && used + tag.offsetWidth + reserve + (tag.nextElementSibling ? 40 : 0) > limit)) break;
        used += tag.offsetWidth + 4;
        visible++;
      }
      setOverflow(known.length - visible);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (extra.current) observer.observe(extra.current);
    return () => observer.disconnect();
  }, [tags, locale, !!action, !!onRemove]);
  if (!known.length && !action) return null;
  const label = t(expanded ? "z9VPrQ" : "mriLXL");
  return <div ref={list} className="up-boardTags">
    <ul aria-label={t("EfjTi4")}>{known.map((tag, index) => {
      const [Icon, key] = gameTags[tag];
      const hidden = !expanded && index >= known.length - overflow;
      return <li key={tag} className="up-boardTag" aria-hidden={hidden || undefined}>
        <Icon size="xxs" color="currentColor" /><Text tag="span" variant="footnote/medium" color="text-subtle">{t(key)}</Text>
        {onRemove && <Tooltip text={t("Otv9fP")} labelChild={false}><button type="button" className="up-boardRemoveTag wc-focus-ring"
          aria-label={t("GCn1ne", { tag: t(key) })} tabIndex={hidden ? -1 : undefined} onClick={() => onRemove(tag)}><XSmallIcon size="xxs" /></button></Tooltip>}
      </li>;
    })}</ul>
    {overflow > 0 && <Tooltip text={label} labelChild={false}><button type="button" className="up-boardTag wc-focus-ring" aria-expanded={expanded}
      aria-label={expanded ? label : t("F6iMs4", { count: overflow })} onClick={() => setExpanded(!expanded)}>
      {expanded ? <ChevronSmallLeftIcon size="xxs" color="currentColor" /> : <Text tag="span" variant="footnote/medium" color="none">+{overflow}</Text>}
    </button></Tooltip>}
    {action && <span ref={extra}>{action}</span>}
  </div>;
}

export function CoverArt({ game }: { game?: GameRecord }) {
  const [failed, setFailed] = useState<string>();
  const cover = game && boardGameAsset(game.id, game.media?.cover, 256);
  const icon = game && boardGameAsset(game.id, game.media?.icon, 256);
  const name = game?.name ?? t("GIWFlF");
  if (cover && !failed) return <img src={cover} alt={name} draggable={false} onError={() => setFailed(cover)} />;
  if (icon && failed !== icon) return <>
    <img className="up-boardIconBackdrop" src={icon} alt="" draggable={false} />
    <img className="up-boardCoverIcon" src={icon} alt={name} draggable={false} onError={() => setFailed(icon)} />
  </>;
  return <Text tag="span" variant="footnote/medium" lineClamp={3}>{name}</Text>;
}

function GameCard({ entry, detailed, author }: { entry: ProfileGame; detailed: boolean; author: string }) {
  const viewer = useCurrentUser();
  const record = useGameRecord(entry.game_id);
  const hideInvites = useStreamerMode(hideInstantInvites);
  const game = viewer && record && !gameIsRestricted(record, viewer.nsfw_allowed) ? record : undefined;
  const name = game?.name ?? t("GIWFlF");
  const open = game && canOpenGameProfile(game, viewer?.nsfw_allowed) ? () => openGameProfile(game.id, { game }) : undefined;
  const cover = open ? <button type="button" className="up-boardCover wc-focus-ring" onClick={open} aria-label={t("8QLQB+", { gameName: name })}>
    <CoverArt game={game} />
  </button> : <div className="up-boardCover"><CoverArt game={game} /></div>;
  if (!detailed) return <Tooltip text={name} labelChild={false}>{cover}</Tooltip>;
  return <div className="up-boardGrid up-boardCard">
    {cover}
    <div className="up-boardDetails">
      <Heading level={4} variant="heading-xs/medium" color="text-default">{open ? <button type="button" onClick={open} className="up-boardLink wc-focus-ring">{name}</button> : name}</Heading>
      {game && entry.comment?.trim() && <div role="group" aria-label={t("TM0XDY", { name: author })}>
        <QuoteIcon size="xxs" className="up-boardQuote" color="var(--icon-muted)" />
        <Text variant="body-sm/normal" color="text-muted" selectable dir="auto">{hideInvites ? redactInvites(entry.comment) : entry.comment}</Text>
      </div>}
      {game && !!entry.tags?.length && <GameTags tags={entry.tags} />}
    </div>
  </div>;
}

type Games = Extract<ProfileWidget["data"], { games: ProfileGame[] }>;

export function GameList({ data, user }: { data: Games; user: User }) {
  const [expanded, setExpanded] = useState(false);
  const author = displayName(user, null, useRelationship(user.id));
  const detailed = data.type === "current_games" || data.type === "favorite_games";
  const limit = detailed ? 2 : 8;
  if (data.type === "favorite_games") return <GameCard entry={data.games[0]} detailed author={author} />;
  const visible = expanded || data.games.length <= limit ? data.games : data.games.slice(0, limit);
  return <>
    <ul className={detailed ? "up-boardList" : "up-boardGrid"}>
      {visible.map((entry) => <li key={entry.game_id}><GameCard entry={entry} detailed={detailed} author={author} /></li>)}
    </ul>
    {data.games.length > limit && <button className="up-boardExpand wc-focus-ring" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <Text tag="span" variant="body-sm/medium" color="none">{t(expanded ? "6MwJo/" : "lBeKY2")}</Text>
    </button>}
  </>;
}

function reportWidget(user: User, widget: ProfileWidget, preview: ReactNode, application?: ApplicationRecord) {
  const owner = useUserStore.getState().authSession;
  if (!owner) return;
  openModal((close) => application?.conjure_project_id
    ? <ReportApp app={application} source={{ entrypoint: "user_profile_widget" }} owner={owner} onClose={close} />
    : <ReportWidget userId={user.id} widgetId={widget.id} preview={preview} owner={owner} onClose={close} />);
}

function WidgetMenu({ report }: { report(): void }) {
  return <Popout position="right" align="top" renderPopout={({ closePopout }) => <ContextMenu inline onClose={closePopout} aria-label={t("xpSHSk")}
    items={[{ type: "item", id: "flag-widget", label: t("D4GvHE"), color: "danger", icon: FlagIcon, action: report }]} />}>
    <button className="up-boardMenu wc-focus-ring" type="button" aria-label={t("xpSHSk")} aria-haspopup="menu"><MoreHorizontalIcon size="sm" color="currentColor" /></button>
  </Popout>;
}

interface BoardProps {
  user: User;
  guildId?: string;
  onClose: () => void;
  widgets: ProfileWidget[];
  newIds: ReadonlySet<string>;
  scrollTarget?: string;
}

function Board({ user, guildId, widgets, newIds, scrollTarget, onClose }: BoardProps) {
  const label = useId();
  const reduced = useReducedMotion();
  const [target] = useState(scrollTarget);
  const scrolled = useRef(false);
  const privateMode = useStreamerMode(hidePersonalInformation);
  const identities = useBoardIdentities(user.id, widgets, privateMode);
  const scroll: RefCallback<HTMLSpanElement> = useCallback((heading) => {
    if (!heading || scrolled.current) return;
    const frame = requestAnimationFrame(() => {
      heading.closest("section")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
      scrolled.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [reduced]);
  return <div className={cx("up-board", !reduced && "up-boardMotion")}>{widgets.map((widget) => {
    const { id, data } = widget;
    const app = data.type === "application";
    if ((app && privateMode) || ("games" in data && !data.games.length)) return null;
    const titleId = `${label}-${id}`;
    const title = (name: ReactNode) => <Text tag="h3" id={titleId} className="up-boardHeading" variant={app ? "body-sm/medium" : "heading-xs/medium"}>
      <span ref={target === id ? scroll : undefined}>{name}</span>
      {newIds.has(id) && <span className="up-boardNew" role="img" aria-label={t("ceMCll")} />}
    </Text>;
    const plain = (name: ReactNode) => <Text tag="h3" variant="heading-xs/medium">{name}</Text>;
    const heading = (preview: ReactNode) => <div className="up-boardSectionHeader">{title(widgetName(widget))}
      <WidgetMenu report={() => reportWidget(user, widget, <>{plain(widgetName(widget))}{preview}</>)} /></div>;
    return <section key={id} className={cx("up-boardWidget", app && "up-boardApp")} aria-labelledby={titleId}>
      {app ? <BoardApplication widget={widget} applicationId={data.application_id} profile={identities?.get(data.application_id)} title={title}
          report={(application) => reportWidget(user, widget, <BoardApplication passive widget={widget} applicationId={application.id}
            profile={identities?.get(application.id)} title={plain} />, application)}
          footer={application => <WidgetAttribution application={application} userId={user.id} guildId={guildId} onClose={onClose} />} />
        : data.type === "clips_gallery" ? <BoardClips clips={data.clips} heading={heading(<BoardClips clips={data.clips} heading={null} />)} />
        : <>{heading(<GameList data={data} user={user} />)}<GameList data={data} user={user} /></>}
    </section>;
  })}</div>;
}

export function ProfileBoard(props: BoardProps) {
  const viewer = useCurrentUser();
  const hidden = useRelationshipStore(() => isBlockedOrIgnored(props.user.id));
  const generation = useLurkingStore((state) => state.connected ? state.generation : null);
  if (!viewer || viewer.id === props.user.id || generation == null || hidden) return null;
  return <Board key={`${viewer.id}:${generation}:${props.user.id}`} {...props} />;
}
