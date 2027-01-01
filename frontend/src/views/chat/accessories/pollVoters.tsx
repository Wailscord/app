import { useEffect, useState } from "react";
import { Avatar, Button, EmptyState, Modal, Scroller, Spinner, TabBar, Text, TextButton, Tooltip, openContextMenu } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { getLocale, t } from "@/i18n";
import { getMember, getRelationship, isBlockedOrIgnored, useChannel, useMember, useRelationship, useUser } from "@/stores";
import { fetchPollVoters, POLL_VOTER_LIMIT } from "@/stores/actions";
import { displayAvatarURL, displayName, userTag } from "@/utils";
import { openModal } from "@/views/menus/shared";
import { openUserProfileModal, UserContextMenu } from "@/views/profile";
import { AccessoryEmoji } from "./emoji";
import { appendPollVoters, totalVotes } from "./pollMath";
import { useLivePoll } from "./pollState";
import "./pollVoters.css";

interface VotersProps {
  channelId: string;
  messageId: string;
  answerId: number;
}

function previewNames(users: User[], count: number, guildId?: string) {
  const [a, b, c] = users.filter((user) => !isBlockedOrIgnored(user.id)).map((user) =>
    displayName(user, getMember(guildId, user.id), guildId ? undefined : getRelationship(user.id)));
  if (!a) return users.length ? t("yVX6kE", { n: count }) : "";
  const n = Math.max(0, count - (c ? 3 : b ? 2 : 1));
  if (!b) return n ? t("SV/iZn", { a, n }) : a;
  if (!c) return t(n ? "YBnZK0" : "O5+f5c", { a, b, n });
  return t(n ? "ThXp+N" : "0UzBM3", { a, b, c, n });
}

export function AnswerVotes({ count, channelId, messageId, answerId }: VotersProps & { count: number }) {
  const channel = useChannel(channelId);
  const [active, setActive] = useState(false);
  const [preview, setPreview] = useState<User[]>([]);
  useEffect(() => {
    if (!active || count === 0) return;
    let live = true;
    fetchPollVoters(channelId, messageId, answerId, undefined, 3).then(
      (users) => { if (live) setPreview(users); },
      () => { if (live) setPreview([]); },
    );
    return () => { live = false; };
  }, [active, count, channelId, messageId, answerId]);
  return <Tooltip text={active ? previewNames(preview, count, channel?.guild_id) : ""} labelChild={false}>
    <TextButton variant="secondary" textVariant="body-xs/semibold" onMouseEnter={() => setActive(true)} onMouseLeave={() => setActive(false)}
      onFocus={() => setActive(true)} onBlur={() => setActive(false)} aria-description={t("cHfFql")}
      onClick={() => openPollVoters(channelId, messageId, answerId)}>{t("XRkuof", { count })}</TextButton>
  </Tooltip>;
}

function Voter({ voter, channel }: { voter: User; channel: Channel }) {
  const user = useUser(voter.id) ?? voter;
  const member = useMember(channel.guild_id, user.id);
  const relationship = useRelationship(user.id);
  return <button className="pollVoter" onClick={() => openUserProfileModal(user.id, channel.guild_id)}
    onContextMenu={(event) => openContextMenu(event, (close) => <UserContextMenu user={user} guildId={channel.guild_id} channelId={channel.id} onClose={close} />)}>
    <Avatar src={displayAvatarURL(user, member, channel.guild_id, false, 32)} size={32} aria-hidden />
    <span className="pollVoterInfo">
      <Text tag="span" variant="body-md/normal">{displayName(user, member, channel.guild_id ? undefined : relationship)}</Text>
      <span className="pollVoterTag">{userTag(user)}</span>
    </span>
  </button>;
}

function NoVoters() {
  return <EmptyState className="pollNoVoters" title={t("vhQK3o")}>{t("bwytdh")}</EmptyState>;
}

function VoterList({ channel, messageId, answerId, count }: { channel: Channel; messageId: string; answerId: number; count: number }) {
  const [users, setUsers] = useState<User[]>([]);
  const [status, setStatus] = useState<"loading" | "more" | "done" | "error">("loading");
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (status !== "loading") return;
    let live = true;
    fetchPollVoters(channel.id, messageId, answerId, users.at(-1)?.id).then((page) => {
      if (!live) return;
      const next = appendPollVoters(users, page, count, POLL_VOTER_LIMIT);
      setUsers(next.users);
      setStatus(next.hasMore ? "more" : "done");
    }, (reason: unknown) => {
      if (!live) return;
      setError(reason instanceof Error ? reason.message : t("eAn6z2"));
      setStatus("error");
    });
    return () => { live = false; };
  }, [status, channel.id, messageId, answerId, count, users]);
  if (!users.length && status === "done") return <NoVoters />;
  return <Scroller fade className="pollVotersList" aria-busy={status === "loading"} onScroll={({ currentTarget: el }) => {
    if (status === "more" && el.scrollTop + el.clientHeight >= el.scrollHeight - 52) setStatus("loading");
  }}>
    {users.map((user) => <Voter key={user.id} voter={user} channel={channel} />)}
    {status === "loading" && <div className="pollVotersLoading"><Spinner /></div>}
    {status === "error" && <div className="pollVotersError">
      <Text role="alert" color="text-feedback-critical">{error}</Text>
      <Button variant="secondary" size="small" onClick={() => setStatus("loading")}>{t("w3ND8L")}</Button>
    </div>}
  </Scroller>;
}

function PollVoters({ channelId, messageId, answerId, onClose }: VotersProps & { onClose(): void }) {
  const [selected, setSelected] = useState(answerId);
  const channel = useChannel(channelId);
  const poll = useLivePoll(channelId, messageId)?.poll;
  const counts = poll?.results?.answer_counts ?? [];
  const tabs = poll?.answers.map(({ answer_id: id, poll_media: media }) => {
    const count = counts.find((result) => result.id === id)?.count ?? 0;
    const option = media.text || media.emoji?.name || t("Cq44Rg");
    return {
      id: String(id), count, "aria-label": t("wqBc7A", { numVotes: count, option }),
      label: <>{media.emoji && <AccessoryEmoji emoji={media.emoji} size={16} />}
        <Tooltip text={option} position="left"><span className="pollVotersOption">{media.text}</span></Tooltip>
        <span>({count.toLocaleString(getLocale())})</span></>,
    };
  }) ?? [];
  const tab = tabs.find((entry) => entry.id === String(selected));
  const available = !!channel && !!poll && !!tab;
  useEffect(() => { if (!available) onClose(); }, [available, onClose]);
  if (!available) return null;
  const total = totalVotes(counts);
  return <Modal title={poll.question.text || t("RgIi2B")} subtitle={t("XRkuof", { count: total })} size="large" className="pollVotersModal" onClose={onClose}>
    <div className="pollVotersLayout">
      <Scroller fade className="pollVotersTabs"><TabBar type="side" look="themed" items={tabs} selected={tab.id} onSelect={(id) => setSelected(Number(id))} aria-label={t("qbir+4")} /></Scroller>
      <div role="tabpanel" aria-label={tab["aria-label"]} className="pollVotersPanel">
        {tab.count > 0 ? <VoterList key={`${selected}:${tab.count}`} channel={channel} answerId={selected} messageId={messageId} count={tab.count} /> : <NoVoters />}
      </div>
    </div>
  </Modal>;
}

export function openPollVoters(channelId: string, messageId: string, answerId: number) {
  openModal((close) => <PollVoters channelId={channelId} messageId={messageId} answerId={answerId} onClose={close} />);
}
