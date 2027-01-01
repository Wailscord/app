import { useContext } from "react";
import { createPortal } from "react-dom";
import { Avatar, Popout, Text, Tooltip } from "@/components/common";
import type { Channel, VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { GroupIcon } from "@/icons";
import { useVoiceStatesForChannel } from "@/stores";
import { useParticipantAudio } from "@/stores/participantAudio";
import { useActivities } from "@/stores/presence";
import { displayAvatarURL } from "@/utils";
import { StreamGame } from "@/views/gameProfile/commerce/CallGift";
import { streamedGameName } from "@/views/members/activity";
import { UserPopout } from "@/views/profile/UserPopout";
import { CallClips } from "./CallClips";
import { CallHeaderContext, HeaderTool } from "./CallHeaderSlots";
import type { CallRosterState } from "./CallRoster";
import { HeaderSpeakers } from "./HeaderSpeakers";
import type { LiveCall } from "./liveVoice";
import { participantMenuProps } from "./ParticipantMenu";
import { useSpeakingProps } from "./speaking";
import { useTileIdentity } from "./StreamTile";
import { voiceStatusOf } from "./voiceStatusOf";

function StreamTitle({ channel, state }: { channel: Channel; state: VoiceState }) {
  const { user, member, name } = useTileIdentity(channel, state);
  const game = streamedGameName(useActivities(state.user_id));
  return <>
    <span className="callHeaderDivider" aria-hidden />
    <Avatar size={24} src={user && displayAvatarURL(user, member, channel.guild_id)} aria-hidden />
    <Text variant="body-md/medium" color="text-strong" lineClamp={1}>
      {game ? t("9jpVOZ", { username: name, applicationName: game }) : t("+h0Z59", { username: name })}
    </Text>
    <StreamGame userId={state.user_id} />
  </>;
}

function Member({ channel, state }: { channel: Channel; state: VoiceState }) {
  const { user, member, name } = useTileIdentity(channel, state);
  const speech = useSpeakingProps(state.user_id, channel.id);
  const status = voiceStatusOf(state, useParticipantAudio((s) => s.users.get(state.user_id)?.muted === true));
  const Icon = status?.icon;
  return <Popout position="left" renderPopout={({ closePopout }) =>
    <UserPopout userId={state.user_id} guildId={channel.guild_id} channelId={channel.id} onClose={closePopout} />}>
    <button type="button" className="callMember wc-focus-ring" {...participantMenuProps(channel, state)} {...speech}>
      <Avatar size={24} src={user && displayAvatarURL(user, member, channel.guild_id)} aria-hidden />
      <Text tag="span" variant="body-sm/medium" color="none" lineClamp={1}>{name}</Text>
      {Icon && <Icon size="xs" color={status.server ? "var(--icon-feedback-critical)" : "currentColor"} />}
    </button>
  </Popout>;
}

function Members({ channel }: { channel: Channel }) {
  const states = useVoiceStatesForChannel(channel.id);
  const label = t("jNqDh/");
  return <Popout position="bottom" renderPopout={() => <div className="callMemberList" role="group" aria-label={label}>
    <h3>{t("e95u3C", { count: states.length })}</h3>
    <div className="scroller-thin">{states.map((state) => <Member key={state.user_id} channel={channel} state={state} />)}</div>
  </div>}>
    <button type="button" className="callMembersButton wc-focus-ring" aria-label={`${label}: ${states.length}`}>
      <Tooltip text={label} position="bottom" labelChild={false}><span><GroupIcon size="md" /><span className="body-md/normal">{states.length}</span></span></Tooltip>
    </button>
  </Popout>;
}

export function CallHeader({ channel, call, roster }: { channel: Channel; call: LiveCall; roster: CallRosterState }) {
  const slots = useContext(CallHeaderContext);
  const { focus, stream, hidden, states, streams } = roster;
  const collapsed = !!focus && hidden && states.length + streams.length > 1;
  return <>
    {focus && stream && slots?.title && createPortal(<StreamTitle key={focus.user_id} channel={channel} state={focus} />, slots.title)}
    {collapsed && <HeaderTool place="speakers"><HeaderSpeakers channel={channel} /></HeaderTool>}
    {call.clipsEnabled && <HeaderTool place="clips"><CallClips warning={call.clipsWarning} /></HeaderTool>}
    {collapsed && <HeaderTool place="members"><Members channel={channel} /></HeaderTool>}
  </>;
}
