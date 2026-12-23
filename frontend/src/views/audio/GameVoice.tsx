import { OverflowCount, Avatar, Button, Popout, Text, Tooltip, type MenuEntry } from "@/components/common";
import type { Channel, VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { ChatIcon, VoiceNormalIcon } from "@/icons";
import { channelPath, navigate, splitThreadPath } from "@/router";
import { useCan, useChannel, useMember, useUser, useVoiceStatesForChannel, useVoiceStateStore } from "@/stores";
import { useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { canInteractInThread, useAccess } from "@/stores/channelAccess";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { displayAvatarURL, displayName, Permissions } from "@/utils";
import { UserPopout } from "@/views/profile";
import { canJoinCall } from "./calls";
import { joinVoiceShortcut } from "./GuildVoiceJoin";
import { useLiveVoice } from "./liveVoice";
import { gameThreadVoice } from "./threadVoice";
import { voiceJoinRequest } from "./voiceTargets";
import "./gameVoice.css";

function useGameVoice(thread: Channel) {
  const call = useLiveVoice((s) => s.call);
  const active = call?.channelId === thread.id ? call : undefined;
  useVoiceSessionId();
  const eligible = useAccess(() => canJoinCall(thread));
  const available = useVoiceStateStore(() => !!voiceJoinRequest(thread.id));
  function join() {
    if (active) return navigate(channelPath(thread.guild_id ?? null, thread.id));
    const request = voiceJoinRequest(thread.id);
    if (request) joinVoiceShortcut(request);
  }
  return { active, eligible, join: eligible && (active || available) ? join : undefined };
}

export function useThreadVoiceEntries(channel: Channel | undefined): MenuEntry[] {
  const parent = useChannel(channel?.parent_id);
  const occupied = useVoiceStatesForChannel(channel?.id ?? "").length > 0;
  const inside = useLiveVoice((s) => channel != null && s.call?.channelId === channel.id);
  const eligible = useAccess(() => channel != null && gameThreadVoice(channel, parent) && canJoinCall(channel));
  useVoiceSessionId();
  const request = useVoiceStateStore(() => channel != null && eligible && !!voiceJoinRequest(channel.id));
  if (!channel || !eligible || inside) return [];
  const { guild_id, parent_id } = channel;
  const entries: MenuEntry[] = [{ type: "item", id: "join-thread-voice", label: t(occupied ? "0D/6Rz" : "My50nf"), disabled: !request, action: () => {
    const target = voiceJoinRequest(channel.id);
    if (target) joinVoiceShortcut(target);
  } }];
  if (occupied && guild_id && parent_id) entries.push({ type: "item", id: "open-chat", label: t("ZXxLQg"),
    action: () => navigate(splitThreadPath(guild_id, parent_id, channel.id)) });
  return entries;
}

function VoicePeer({ thread, state }: { thread: Channel; state: VoiceState }) {
  const id = state.user_id;
  const user = useUser(id) ?? state.member?.user;
  const member = useMember(thread.guild_id, id) ?? state.member;
  if (!user) return null;
  const label = displayName(user, member);
  return <Popout position="bottom" renderPopout={({ closePopout }) =>
    <UserPopout userId={id} guildId={thread.guild_id} channelId={thread.id} onClose={closePopout} />}>
    <button className="gameVoicePeer wc-focus-ring" aria-label={label} title={label}>
      <Avatar src={displayAvatarURL(user, member, thread.guild_id)} size={24} aria-hidden />
    </button>
  </Popout>;
}

function VoiceButton({ thread }: { thread: Channel }) {
  const { active, eligible, join } = useGameVoice(thread);
  const connect = useCan(Permissions.CONNECT, thread);
  const label = t(active ? "3xjX0U" : "ficpp7");
  const button = <Button className="gameVoiceJoin" variant={active ? "secondary" : "success"} size="small" aria-label={label}
    disabled={!join} onClick={join}>{t(active ? "3xjX0U" : "VJlc0S")}</Button>;
  if (join) return button;
  const reason = t(connect && eligible ? "yaoRu1" : "yBjQ3q");
  return <Tooltip text={reason}>
    <div className="gameVoiceJoin wc-focus-ring" role="group" tabIndex={0} aria-label={`${label}: ${reason}`}>{button}</div>
  </Tooltip>;
}

const SHOWN_PEERS = 6;

export function GameVoice({ thread }: { thread: Channel }) {
  const active = useLiveVoice((s) => s.call?.channelId === thread.id);
  const joinable = useAccess(() => canInteractInThread(thread));
  const states = useVoiceStatesForChannel(thread.id);
  useRelationshipStore((s) => s.v);
  const peers = states.filter((voice) => !isBlockedOrIgnored(voice.user_id));
  return <div className="gameVoice">
    <div className="gameVoiceInfo">
      <div className="gameVoiceLabel">
        <VoiceNormalIcon size="refresh_sm" color={peers.length > 0 ? "var(--icon-feedback-positive)" : "var(--icon-subtle)"} />
        <Text variant="body-md/medium" color={active ? "text-strong" : "text-muted"}>{t("Xd2NFi")}</Text>
      </div>
      {peers.length > 0 && <div className="gameVoicePeers">
        {peers.slice(0, SHOWN_PEERS).map((state) => <VoicePeer key={state.user_id} thread={thread} state={state} />)}
        {peers.length > SHOWN_PEERS && <span className="gameVoiceMore"><OverflowCount count={peers.length - SHOWN_PEERS} /></span>}
      </div>}
    </div>
    {joinable && <VoiceButton thread={thread} />}
  </div>;
}

export function GameThreadActions({ thread }: { thread: Channel }) {
  const parent = useChannel(thread.parent_id);
  if (!gameThreadVoice(thread, parent)) return null;
  return <Actions thread={thread} />;
}

function Actions({ thread }: { thread: Channel }) {
  const { eligible, join } = useGameVoice(thread);
  const { guild_id, parent_id } = thread;
  if (!eligible || !guild_id || !parent_id) return null;
  return <>
    <Tooltip text={t("96ANUN")}><button className="vc_iconItem vc_iconBase vc_iconNoChannelInfo" aria-label={t("96ANUN")} disabled={!join} onClick={join}>
      <VoiceNormalIcon size="xs" className="vc_actionIcon" />
    </button></Tooltip>
    <Tooltip text={t("ZXxLQg")}><button className="vc_iconItem vc_iconBase vc_iconNoChannelInfo" aria-label={t("ZXxLQg")}
      onClick={() => navigate(splitThreadPath(guild_id, parent_id, thread.id))}><ChatIcon size="xs" className="vc_actionIcon" /></button></Tooltip>
  </>;
}
