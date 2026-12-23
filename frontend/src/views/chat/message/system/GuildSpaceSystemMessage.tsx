import { useEffect, type ReactNode } from "react";
import type { Channel, Message, User } from "@/discord/types";
import { MusicIcon, PaintbrushThinIcon, TrophyIcon } from "@/icons";
import { t, tx, type MessageKey } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { useMember, useRelationship, useUser } from "@/stores";
import { requestMembers } from "@/stores/actions/members";
import { refreshed } from "@/stores/copyRefresh";
import { getUser, useUserStore } from "@/stores/user";
import { assetURL, displayName } from "@/utils";
import { Username } from "../Header";
import { leaderboardCaption, musicCaption } from "./guildSpaceCopy";
import { SystemRow } from "./SystemRow";
import "./guildSpaceSystemMessage.css";

type Props = { message: Message; channel: Channel; compact: boolean };

function useSystemName(user: User | undefined, channel: Channel) {
  const member = useMember(channel.guild_id, user?.id);
  const relationship = useRelationship(user?.id ?? "");
  return {
    name: user ? displayName(user, member, channel.guild_id == null ? relationship : undefined) : null,
    hook: (children: ReactNode, key: string) => user ? <Username key={key} user={user} channel={channel} /> : children,
  };
}

function GuildSpaceAction({ guildId, label }: { guildId: string; label: MessageKey }) {
  const href = channelPath(guildId, "guild-space");
  return <span> &mdash; <a className="sys-link" href={href} onClick={(event) => { event.preventDefault(); navigate(href); }}>{t(label === "RzWDqY" ? refreshed(label, "FF/m5W") : label)}</a></span>;
}

function WinnerCrown() {
  return <span className="guildSpaceWinner"><img width={16} height={16} alt="" aria-hidden src={assetURL("content/e3ff12ce9ff6af64661e245a86c558e608cffbcb918af93a1114fe79804d7861.png")} srcSet={`${assetURL("content/8f5f221111fa3615d69d879043b508468a28555a8f79f1d8c2c72c02d341f6cd.png")} 2x, ${assetURL("content/7932e36c4b8669c5e63659892d67e50374cd334d7d34026d428db30055172f4a.png")} 3x`} /></span>;
}

function LeaderboardMessage({ message, channel, compact }: Props) {
  const board = message.guild_space_data?.leaderboard;
  const subject = useSystemName(useUser(board?.user_id ?? undefined), channel);
  const previous = useSystemName(useUser(board?.secondary_user_id ?? undefined), channel);
  const caption = leaderboardCaption(board, subject.name, previous.name);
  if (!caption || !channel.guild_id) return null;
  return <SystemRow message={message} compact={compact} icon={<TrophyIcon size="sm" color="var(--icon-muted)" />}>
    {tx(caption.message, { ...caption.values,
      usernameHook: (children, key) => <span key={key}>{subject.hook(children, key)}{board?.event === 1 && <WinnerCrown />}</span>,
      previousUsernameHook: previous.hook,
    })}<GuildSpaceAction guildId={channel.guild_id} label="O1h3uU" />
  </SystemRow>;
}

function MusicMessage({ message, channel, compact }: Props) {
  const music = message.guild_space_data?.music;
  const userId = music?.user_id ?? undefined;
  const subject = useSystemName(useUser(userId), channel);
  useEffect(() => {
    if (channel.guild_id && userId) requestMembers(channel.guild_id, [userId]);
  }, [channel.guild_id, userId]);
  const caption = musicCaption(music, subject.name);
  if (!caption || !channel.guild_id) return null;
  return <SystemRow message={message} compact={compact} icon={<MusicIcon size="xs" />}>
    {tx(caption.message, { ...caption.values, usernameHook: subject.hook })}<GuildSpaceAction guildId={channel.guild_id} label="RzWDqY" />
  </SystemRow>;
}

function WhiteboardMessage({ message, channel, compact, data }: Props & { data: NonNullable<NonNullable<Message["guild_space_data"]>["whiteboard_busy"]> }) {
  useUserStore((state) => state.v);
  const samples: User[] = [];
  for (const id of data.sampled_user_ids) {
    const user = getUser(id);
    if (user) samples.push(user);
    if (samples.length === 2) break;
  }
  const first = useSystemName(samples[0], channel);
  const second = useSystemName(samples[1], channel);
  const additionalCount = data.connected_user_count - samples.length;
  const generic = samples.length === 0 || additionalCount <= 0;
  return <SystemRow message={message} compact={compact} icon={<PaintbrushThinIcon size="xs" />}>
    {generic ? t("Sxxqdx") : tx("fcmI49", { displayCount: samples.length, username: first.name, usernameHook: first.hook, username2: second.name, username2Hook: second.hook, additionalCount })}
    {channel.guild_id && <GuildSpaceAction guildId={channel.guild_id} label="RzWDqY" />}
  </SystemRow>;
}

export function GuildSpaceSystemMessage(props: Props) {
  const data = props.message.guild_space_data;
  if (data?.whiteboard_busy) return <WhiteboardMessage {...props} data={data.whiteboard_busy} />;
  if (data?.leaderboard) return <LeaderboardMessage {...props} />;
  if (data?.music) return <MusicMessage {...props} />;
  return null;
}
