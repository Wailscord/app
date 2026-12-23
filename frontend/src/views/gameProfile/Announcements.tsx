import { useEffect } from "react";
import { Heading, Text } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import type { Message, Poll } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { getLocale, t, tx } from "@/i18n";
import { ReactionIcon } from "@/icons";
import { Markdown, parseMessage } from "@/markdown";
import { InvitePreview } from "@/markdown/InvitePreview";
import { channelPath, navigate } from "@/router";
import { previewForwardedMessage } from "@/stores/actions/lurking";
import { fetchGameCommunityInvite, gameCommunityInviteCode, useGameCommunityStore, validGameCommunityInvite } from "@/stores/gameCommunities";
import { isJoinedGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUserId } from "@/stores/user";
import { expiryLabel } from "@/views/chat/accessories/polls";
import { previewImage } from "@/views/discoverGames/personal";
import { GameShelf } from "@/views/discoverGames/shared";
import { openModal } from "@/views/menus/shared";
import { useBoardResource } from "@/views/profile/boardChoicesData";
import { announcementParts } from "./announcementParts";

interface Announcements { messages?: Message[]; guild_id?: string | null; channel_id?: string | null }

const latest = { limit: ["8"] };

function gameInvite(game: GameRecord) {
  const code = gameCommunityInviteCode(game);
  const entry = code ? useGameCommunityStore.getState().invites.get(code) : undefined;
  return { code, invite: validGameCommunityInvite(entry?.invite) ? entry.invite : undefined };
}

function openAnnouncement(game: GameRecord, listedGuild: string, channelId: string, messageId: string) {
  const { code, invite } = gameInvite(game);
  const guildId = invite?.guild?.id ?? listedGuild;
  if (isJoinedGuild(guildId)) return navigate(channelPath(guildId, channelId, messageId));
  const account = getCurrentUserId();
  if (!account) return;
  if (code && invite?.guild && !invite.guild.features?.includes("PREVIEW_ENABLED")) {
    openModal((close) => <InvitePreview code={code} account={account} close={close} />);
    return;
  }
  const { generation } = useLurkingStore.getState();
  const current = () => generation === useLurkingStore.getState().generation && getCurrentUserId() === account;
  void previewForwardedMessage(guildId, channelId, messageId, current).catch((error: unknown) => {
    if (current() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("+XstB0"), { kind: "error" });
  });
}

function PollCard({ message, poll, onOpen }: { message: Message; poll: Poll; onOpen: () => void }) {
  const answers = poll.answers.slice(0, 3), hidden = poll.answers.length - answers.length;
  const open = poll.expiry != null && Date.parse(poll.expiry) > Date.now();
  return <button type="button" className="gameProfileAnnouncement wc-focus-ring" onClick={onOpen}>
    <Heading variant="heading-sm/semibold" lineClamp={2}>{poll.question.text}</Heading>
    <span className="gameProfilePollAnswers">
      {answers.map((answer) => <Text key={answer.answer_id} tag="span" variant="body-sm/medium" color="text-default" lineClamp={1}>{answer.poll_media.text}</Text>)}
    </span>
    {hidden > 0 && <Text tag="span" variant="body-xs/medium" color="text-muted">{t("mv/nIa", { count: hidden })}</Text>}
    <Text tag="span" variant="body-xs/medium" color="text-muted" className="gameProfileAnnouncementMeta">{tx("t0FTsH", {
      createdAt: new Date(message.timestamp), expiryLabel: open && poll.expiry ? expiryLabel(poll.expiry, Date.now()) : t("e+J3JZ"),
    })}</Text>
  </button>;
}

function AnnouncementCard({ message, guildId, onOpen }: { message: Message; guildId: string; onOpen: () => void }) {
  if (message.poll) return <PollCard message={message} poll={message.poll} onOpen={onOpen} />;
  const { title, body, embed } = announcementParts(message);
  const image = previewImage(message, 320);
  const reactions = message.reactions?.reduce((total, reaction) => total + reaction.count, 0) ?? 0;
  const source = embed?.author ?? embed?.provider;
  const files = !image && !title && !body.trim() ? message.attachments?.map((file) => file.filename).join(", ") : undefined;
  return <button type="button" className="gameProfileAnnouncement wc-focus-ring" onClick={onOpen}>
    {image && <img src={image.src} alt="" loading="lazy" draggable={false} />}
    {embed?.url && <Text tag="span" variant="body-xs/medium" color="text-link" lineClamp={1}>{embed.url}</Text>}
    {source && <span className="gameProfileAnnouncementEmbed" style={{ borderInlineStartColor: embed?.color }}>
      <Text tag="span" variant="body-xs/semibold" color="text-strong" lineClamp={1}>{source}</Text></span>}
    {title && <Heading variant="heading-sm/semibold" lineClamp={1}>{title}</Heading>}
    {body && <div className="gameProfileAnnouncementBody markup" inert><Markdown nodes={parseMessage(body)} guildId={guildId} channelId={message.channel_id} /></div>}
    {files && <Text tag="span" variant="body-sm/medium" color="text-default" lineClamp={3}>{files}</Text>}
    <span className="gameProfileAnnouncementMeta">
      <Text tag="span" variant="body-xs/medium" color="text-muted">{new Date(message.timestamp).toLocaleDateString(getLocale(), { dateStyle: "long" })}</Text>
      {reactions > 0 && <span><ReactionIcon size="xs" color="currentColor" />
        <Text tag="span" variant="body-xs/medium" color="text-muted">{reactions.toLocaleString(getLocale())}</Text></span>}
    </span>
  </button>;
}

export function GameAnnouncements({ game, onClose }: { game: GameRecord; onClose: () => void }) {
  const code = gameCommunityInviteCode(game);
  const result = useBoardResource<Announcements>(`/games/${game.id}/announcements`, latest);
  useEffect(() => { if (code) void fetchGameCommunityInvite(code); }, [code]);
  if (!result) return code ? <GameShelf title={t("B0BV3Y")} loading /> : null;
  const { messages, guild_id: guildId, channel_id: channelId } = result.data ?? {};
  if (!guildId || !channelId || !Array.isArray(messages) || !messages.length) return null;
  return <GameShelf title={t("B0BV3Y")} loading={false}>{messages.map((message) => <AnnouncementCard key={message.id} message={message} guildId={guildId}
    onOpen={() => { onClose(); openAnnouncement(game, guildId, channelId, message.id); }} />)}</GameShelf>;
}
