import { useEffect } from "react";
import { Heading, Text } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import type { Message, Poll } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { getLocale, t, tx } from "@/i18n";
import { ReactionIcon } from "@/icons";
import { Markdown, parseMessage } from "@/markdown";
import { InvitePreview } from "@/markdown/InvitePreview";
import { proxied } from "@/platform/native";
import { channelPath, navigate } from "@/router";
import { previewForwardedMessage, previewMediaChannel } from "@/stores/actions/lurking";
import { fetchGameCommunityInvite, gameCommunityInviteCode, useGameCommunityStore, validGameCommunityInvite } from "@/stores/gameCommunities";
import { isJoinedGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUserId } from "@/stores/user";
import { expiryLabel } from "@/views/chat/accessories/polls";
import { previewImage } from "@/views/discoverGames/personal";
import { ShelfList } from "@/views/discoverGames/shared";
import { openModal } from "@/views/menus/shared";
import { useBoardResource } from "@/views/profile/boardChoicesData";
import { announcementParts, type AnnouncementParts } from "./announcementParts";
import { Placeholder, ProfileShelf, ProfileShelfSkeleton } from "./ProfileShelf";

interface Announcements { messages?: Message[]; guild_id?: string | null; channel_id?: string | null }

const latest = { limit: ["8"] };

function gameInvite(game: GameRecord) {
  const code = gameCommunityInviteCode(game);
  const entry = code ? useGameCommunityStore.getState().invites.get(code) : undefined;
  return { code, invite: validGameCommunityInvite(entry?.invite) ? entry.invite : undefined };
}

function openAnnouncement(game: GameRecord, listedGuild: string, channelId: string, messageId?: string) {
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
  void (messageId ? previewForwardedMessage(guildId, channelId, messageId, current) : previewMediaChannel(guildId, channelId, current)).catch((error: unknown) => {
    if (current() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("+XstB0"), { kind: "error" });
  });
}

function Meta({ message, source }: { message: Message; source?: AnnouncementParts["embed"] }) {
  const reactions = message.reactions?.reduce((total, reaction) => total + reaction.count, 0) ?? 0;
  const date = new Date(message.timestamp).toLocaleDateString(getLocale(), { dateStyle: "long" });
  return <span className="gameProfileAnnouncementMeta">
    {source?.providerIcon && <img src={proxied(source.providerIcon)} alt="" width={16} height={16} draggable={false} />}
    <Text tag="span" variant="body-xs/medium" color="text-muted">{source?.provider ? `${source.provider} \u00b7 ${date}` : date}</Text>
    {reactions > 0 && <span><ReactionIcon size="xs" color="currentColor" />
      <Text tag="span" variant="body-xs/medium" color="text-muted">{reactions.toLocaleString(getLocale())}</Text></span>}
  </span>;
}

function PollCard({ message, poll, onOpen }: { message: Message; poll: Poll; onOpen: () => void }) {
  const answers = poll.answers.slice(0, 3), hidden = poll.answers.length - answers.length;
  const open = poll.expiry != null && Date.parse(poll.expiry) > Date.now();
  return <button type="button" className="gameProfileAnnouncement wc-focus-ring" onClick={onOpen}><span className="gameProfileAnnouncementText">
    <Heading variant="heading-sm/semibold" lineClamp={2}>{poll.question.text}</Heading>
    <span className="gameProfilePollAnswers">
      {answers.map((answer) => <span key={answer.answer_id}><Text tag="span" variant="body-sm/medium" color="text-default" lineClamp={1}>{answer.poll_media.text}</Text></span>)}
      {hidden > 0 && <Text tag="span" variant="body-xs/medium" color="text-muted" className="gameProfilePollMore">{t("mv/nIa", { count: hidden })}</Text>}
    </span>
    <span className="gameProfileAnnouncementMeta"><Text tag="span" variant="body-xs/medium" color="text-muted">{tx("t0FTsH", {
      createdAt: new Date(message.timestamp), expiryLabel: open && poll.expiry ? expiryLabel(poll.expiry, Date.now()) : t("e+J3JZ"),
    })}</Text></span>
  </span></button>;
}

function AnnouncementCard({ message, guildId, onOpen }: { message: Message; guildId: string; onOpen: () => void }) {
  if (message.poll) return <PollCard message={message} poll={message.poll} onOpen={onOpen} />;
  const { title, body, embed } = announcementParts(message);
  const image = previewImage(message, 364);
  const picture = image && <span className="gameProfileAnnouncementImage"><img src={image.src} alt="" loading="lazy" decoding="async" draggable={false} /></span>;
  const files = !image && !title && !body.trim() ? message.attachments?.map((file) => file.filename).join(", ") : undefined;
  const text = <>
    {title && <Heading variant="heading-sm/semibold" lineClamp={1}>{title}</Heading>}
    {body && <div className="gameProfileAnnouncementBody markup" inert><Markdown nodes={parseMessage(body)} guildId={guildId} channelId={message.channel_id} /></div>}
  </>;
  return <button type="button" className="gameProfileAnnouncement wc-focus-ring" onClick={onOpen}>
    {!embed && picture}
    <span className="gameProfileAnnouncementText">
      {embed ? <>
        {embed.url && <Text tag="span" variant="body-xs/medium" color="text-link" lineClamp={1}>{embed.url}</Text>}
        <span className="gameProfileAnnouncementEmbed" style={{ borderInlineStartColor: embed.color }}>
          {embed.author && <span className="gameProfileAnnouncementAuthor">
            {embed.authorIcon && <img src={proxied(embed.authorIcon)} alt="" width={20} height={20} draggable={false} />}
            <Text tag="span" variant="body-xs/semibold" color="text-strong">{embed.author}</Text>
          </span>}
          {picture}{text}
        </span>
      </> : text}
      {files && <Text tag="span" variant="body-sm/medium" color="text-default" lineClamp={3}>{files}</Text>}
      <Meta message={message} source={embed} />
    </span>
  </button>;
}

const skeleton = <span className="gameProfileAnnouncement">
  <Placeholder className="gameProfileAnnouncementImage" />
  <span className="gameProfileAnnouncementText"><Placeholder className="gameProfileAnnouncementTitle" /><Placeholder className="gameProfileAnnouncementDate" /></span>
</span>;

export function GameAnnouncements({ game, onClose }: { game: GameRecord; onClose: () => void }) {
  const code = gameCommunityInviteCode(game);
  const result = useBoardResource<Announcements>(`/games/${game.id}/announcements`, latest);
  useEffect(() => { if (code) void fetchGameCommunityInvite(code); }, [code]);
  if (!result) return code ? <div className="gameProfileAnnouncements"><ProfileShelfSkeleton titleWidth={246} viewAll count={3} item={skeleton} /></div> : null;
  const { messages, guild_id: guildId, channel_id: channelId } = result.data ?? {};
  if (!guildId || !channelId || !Array.isArray(messages) || !messages.length) return null;
  const open = (messageId?: string) => {
    onClose();
    openAnnouncement(game, guildId, channelId, messageId);
  };
  return <div className="gameProfileAnnouncements"><ProfileShelf title={t("B0BV3Y")} onViewAll={() => open()}><ShelfList title={t("B0BV3Y")}>
    {messages.map((message) => <AnnouncementCard key={message.id} message={message} guildId={guildId} onOpen={() => open(message.id)} />)}
  </ShelfList></ProfileShelf></div>;
}
