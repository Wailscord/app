import { useContext, useMemo, useState } from "react";
import { Avatar, Button, Popout, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Channel, Message } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { ImageSparkleIcon, LockIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { getRoute, navigate, splitThreadPath } from "@/router";
import { gifAutoPlay, inlineEmbedMedia, useChannel, useGuild, useMember, useUser, useUserSetting } from "@/stores";
import { previewMediaChannel } from "@/stores/actions/lurking";
import { canDownloadMedia } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import { mediaPostAccess, mediaPostTarget, useMediaPost } from "@/stores/mediaPosts";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { assetURL, avatarDecorationURL, displayAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { UserPopout } from "@/views/profile";
import { AttachmentFlags, hasFlag, MessageFlags, sensitiveMedia } from "../constants";
import { Username } from "../message/Header";
import { AttachmentMessage } from "./AttachmentActions";
import { ObscuredMedia } from "./attachments";
import { usePrivateShareSource } from "./useShopSource";
import "./mediaPost.css";

type Target = NonNullable<ReturnType<typeof mediaPostTarget>>;
interface Props { url: string; message: Message; channel: Channel; spoiler: boolean; flags?: number }

export function MediaPostEmbed({ url, message, channel, spoiler, flags }: Props) {
  const target = useMemo(() => mediaPostTarget(url), [url]);
  const source = usePrivateShareSource(message, channel);
  if (!target || !source || spoiler || sensitiveMedia(flags)) return null;
  return <Post target={target} channel={channel} source={source} crosspost={hasFlag(message.flags, MessageFlags.IS_CROSSPOST)} />;
}

function Post({ target, source, channel, crosspost }: { target: Target; source: () => boolean; channel: Channel; crosspost: boolean }) {
  const { guildId, channelId, threadId, messageId } = target;
  const data = useMediaPost(target, crosspost, source);
  const parent = useChannel(channelId), guild = useGuild(guildId);
  const user = useUser(data?.post.authorId), member = useMember(guildId, user?.id);
  const [hovered, setHovered] = useState(false);
  const reduced = useReducedMotion();
  const inline = useUserSetting(inlineEmbedMedia);
  const busy = useLurkingStore((s) => s.pending.has(guildId) || s.leaving.has(guildId));
  if (!data || sensitiveMedia(data.post.flags)) return null;
  const { access, post } = data;
  const route = getRoute();
  const current = () => source() && getRoute() === route && mediaPostAccess(target, crosspost) === access &&
    (!post.authorId || !isBlockedOrIgnored(post.authorId));
  function open() {
    if (!current() || busy) return;
    if (access === "view") navigate(splitThreadPath(guildId, channelId, threadId, messageId));
    else if (access === "subscribe") navigate(`/channels/${guildId}/role-subscriptions`);
    else void previewMediaChannel(guildId, channelId, current).catch((error: unknown) => {
      if (current() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("/YzI63"), { kind: "error" });
    });
  }
  const animate = hovered && !reduced;
  const decoration = member?.avatar_decoration_data ?? user?.avatar_decoration_data;
  const locked = access !== "view" && post.hasMedia;
  const name = parent?.name ?? guild?.name ?? post.guildName;
  return <div className="mediaPost">
    {inline && locked && <button className="mediaPostCover mediaPostLock" disabled={busy} onClick={open}>
      <img alt={t("rIbh8H")} src={assetURL("a4a6886d9e7caa05.jpg")} onError={(event) => { event.currentTarget.hidden = true; }} />
      <Text tag="span" variant="body-sm/semibold" color="none"><LockIcon size="sm" />{t("Yonlia")}</Text>
    </button>}
    {inline && post.thumbnail && <Thumbnail key={post.thumbnail} src={post.thumbnail} flags={post.thumbnailFlags} reduced={reduced}
      download={() => current() && canDownloadMedia(channel.id) && canDownloadMedia(threadId)} />}
    <div className="mediaPostBody">
      <Text variant="body-md/semibold">{post.title}</Text>
      <Text variant="body-sm/normal" color="text-muted">{post.description}</Text>
    </div>
    <div className="mediaPostFooter">
      {user && <Popout position="right" align="top" renderPopout={({ closePopout }) =>
        <UserPopout userId={user.id} guildId={guildId} channelId={channel.id} onClose={closePopout} />}>
        <button className="mediaPostAuthor wc-focus-ring" aria-label={t("KXz3XB")} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
          <Avatar size={40} src={displayAvatarURL(user, member, guildId, animate, 80)} decoration={avatarDecorationURL(decoration?.asset, 96, animate)} />
        </button>
      </Popout>}
      <div className="mediaPostCredit">
        {name && <button className="wc-focus-ring" onClick={open} disabled={busy}>{parent?.name && <ImageSparkleIcon size="refresh_sm" />}
          <Text tag="span" variant="heading-sm/semibold" color="text-strong">{name}</Text>
        </button>}
        {user && <Text variant="body-sm/medium" color="text-muted">{tx("voIDKa", { authorName: displayName(user, member),
          authorNameHook: (_, key) => <Username key={key} user={user} channel={channel} guildId={guildId} /> })}</Text>}
      </div>
      <Button submitting={busy} onClick={open}>{t(access === "view" ? "UsZEBI" : "ReFzYZ")}</Button>
    </div>
  </div>;
}

function Thumbnail({ src, flags, reduced, download }: { src: string; flags: number; reduced: boolean; download: () => boolean }) {
  const [hovered, setHovered] = useState(false);
  const [failed, setFailed] = useState(false);
  const autoplay = useUserSetting(gifAutoPlay);
  const openLink = useContext(AttachmentMessage)?.openLink;
  if (failed) return null;
  const url = new URL(src);
  if (/\.gif$/i.test(url.pathname) && (reduced || (!autoplay && !hovered))) url.searchParams.set("format", "png");
  return <div className="mediaPostCover" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
    <ObscuredMedia spoiler={hasFlag(flags, AttachmentFlags.IS_SPOILER)} sensitive={sensitiveMedia(flags)}>
      <img src={proxied(url.href)} alt={t("rIbh8H")} onError={() => setFailed(true)}
        onContextMenu={(event) => { if (download()) openLink?.(event, src); else event.preventDefault(); }} />
    </ObscuredMedia>
  </div>;
}
