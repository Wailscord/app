import { useEffect, useRef, useState } from "react";
import { Button, Text, Tooltip } from "@/components/common";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { ArrowLargeUpIcon, BellIcon, CheckmarkLargeIcon, ImageSparkleIcon, LinkIcon, XSmallIcon } from "@/icons";
import { t, tx, useLocale } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { getChannel, getCurrentUserId, getMember, hasJoinedThread, isArchivedThread, isJoinedGuild, isModeratorReportChannel, useCurrentUser, useGuild, useMember } from "@/stores";
import { joinThread, leaveThread } from "@/stores/actions/channels";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { channelLink } from "@/stores/channelLinks";
import { dismissMediaPostPrompt, useMediaPostPrompt } from "@/stores/mediaPosts";
import { defaultPostReaction } from "@/views/forum/preview";
import { showActionError } from "@/views/menus/alert";
import { copyText } from "@/views/menus/shared";
import { Reactions } from "../accessories/reactions";
import { ReportTools, ResolveFlag } from "./ReportActions";
import "./postActions.css";

function SharePrompt({ id, copy }: { id: string; copy: () => void }) {
  const help = `https://creator-support.discord.com/hc/${useLocale().toLowerCase()}/articles/14346342766743`;
  return <li className="postSharePrompt">
    <ImageSparkleIcon width={45} height={46} color="var(--text-brand)" />
    <div>
      <Text variant="body-md/semibold" color="text-strong">{t("5uAO7d")}</Text>
      <Text variant="body-sm/medium">{tx("WnfPV3", { helpArticleUrl: help,
        $link: (children, key) => <a key={key} {...contentLink(help)}>{children}</a> })}</Text>
      <Button icon={LinkIcon} onClick={copy}>{t("C5UQC9")}</Button>
    </div>
    <button className="wc-focus-ring" onClick={() => dismissMediaPostPrompt(id)} aria-label={t("WAI6xu")}><XSmallIcon size="xs" /></button>
  </li>;
}

function canFollow(post: Channel) {
  const member = getMember(post.guild_id, getCurrentUserId());
  const parent = getChannel(post.parent_id);
  return post.type === ChannelType.PUBLIC_THREAD && !isArchivedThread(post) && !isModeratorReportChannel(post) &&
    !!parent && !isModeratorReportChannel(parent) && !!member && !member.pending && isJoinedGuild(post.guild_id) && canReadHistory(post);
}

interface Props { post: Channel; parent: Channel; starter?: Message; jump?: (id: string) => void }

export function PostActions({ post, parent, starter, jump }: Props) {
  const bar = useRef<HTMLLIElement>(null);
  const pinned = !jump;
  const [sticky, setSticky] = useState(!pinned && !starter);
  const [limit, setLimit] = useState(3);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [saving, setSaving] = useState(false);
  const guild = useGuild(post.guild_id);
  const account = useCurrentUser()?.id;
  const member = useMember(post.guild_id, account);
  const prompt = useMediaPostPrompt(post.id);
  const follow = useAccess(() => !pinned && canFollow(post));
  const joined = hasJoinedThread(post);
  const first = !!starter && !pinned;
  const report = isModeratorReportChannel(post) || isModeratorReportChannel(parent);
  useEffect(() => {
    const node = bar.current;
    if (!node) return;
    const resize = new ResizeObserver(([entry]) => {
      if (entry) setLimit(Math.max(0, Math.floor((entry.contentRect.width - (pinned ? 110 : 280)) / 58)));
    });
    resize.observe(node);
    const observer = first ? new IntersectionObserver(([entry]) => {
      if (entry) setSticky(entry.intersectionRatio < 1);
    }, { threshold: 1 }) : undefined;
    observer?.observe(node);
    return () => { resize.disconnect(); observer?.disconnect(); clearTimeout(timer.current); };
  }, [first, pinned]);
  function copy() {
    if (!bar.current || account !== getCurrentUserId() || !canReadHistory(post)) return;
    const link = channelLink(post.id, post.guild_id ?? null);
    if (link) copyText(link, () => {
      if (!bar.current) return;
      clearTimeout(timer.current);
      setCopied(true);
      timer.current = setTimeout(() => setCopied(false), 2000);
    });
  }
  async function toggleFollow() {
    const current = getChannel(post.id);
    if (saving || account !== getCurrentUserId() || !current || current.guild_id !== post.guild_id || current.parent_id !== parent.id ||
      !canFollow(current) || joined !== hasJoinedThread(current)) return;
    setSaving(true);
    try { await (joined ? leaveThread : joinThread)(current, "Forum Toolbar"); }
    catch (error) { if (bar.current) showActionError(error); }
    finally { setSaving(false); }
  }
  const fallback = starter && !starter.reactions?.length ? defaultPostReaction(parent.default_reaction_emoji, guild?.emojis ?? [], member?.roles ?? []) : undefined;
  return <>
    <li ref={bar} className={sticky ? "postActions postActionsSticky" : "postActions"}>
      <div className="chatAccessories postReactions">
        {starter && report ? <ReportTools message={starter} post={post} /> : starter && <Reactions channel={post} message={starter} post={{ limit, fallback }} />}
      </div>
      <div className="postActionButtons">
        {report && <ResolveFlag post={post} />}
        {follow && <Tooltip text={t("F7oeDv")}>
          <Button size="small" variant="secondary" icon={joined ? CheckmarkLargeIcon : BellIcon} aria-pressed={joined} submitting={saving} onClick={toggleFollow}>
            {t(joined ? "7OkUzs" : "3aOv+h")}
          </Button>
        </Tooltip>}
        <Tooltip text={t("WqhZss")}>
          <Button size="small" variant="secondary" icon={copied ? CheckmarkLargeIcon : LinkIcon} onClick={copy} aria-label={t("WqhZss")}>
            {copied ? t("t5VZ88") : null}
          </Button>
        </Tooltip>
        {sticky && jump && <Tooltip text={t("nFP4oa")}>
          <Button size="small" variant="secondary" icon={ArrowLargeUpIcon} aria-label={t("nFP4oa")} onClick={() => jump(post.id)} />
        </Tooltip>}
      </div>
    </li>
    {prompt && starter && starter.author.id === account && parent.type === ChannelType.GUILD_MEDIA && <SharePrompt id={post.id} copy={copy} />}
  </>;
}
