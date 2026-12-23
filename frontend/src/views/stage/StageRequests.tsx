import { useEffect, useState } from "react";
import { Avatar, Button, Heading, Popout, Scroller, Switch, Text, Tooltip, useEscapeLayer } from "@/components/common";
import type { Channel, VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { HandRequestSpeakIcon, MicrophoneArrowRightIcon, XSmallIcon } from "@/icons";
import { usePhone } from "@/platform/phone";
import { useCan, useMember, useStatus, useUser, useVoiceStatesForChannel } from "@/stores";
import { changeStageVoice } from "@/stores/actions/stage";
import { saveOverwrite } from "@/stores/actions/overwrites";
import { useAccess } from "@/stores/channelAccess";
import { getEveryoneRole, getSortedRoles } from "@/stores/guild";
import { useMemberColor } from "@/stores/member";
import { stageRole, type StageInstance } from "@/stores/stage";
import { defaultAvatarURL, displayAvatarURL, displayName } from "@/utils";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";
import { timestampFromId } from "@/utils/snowflake";
import { participantMenuProps } from "@/views/audio/ParticipantMenu";
import { Sparkles } from "@/views/events/Sparkles";
import { UserPopout } from "@/views/profile";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { stageFailure } from "./stageFailure";

const day = 86_400_000;

export function useStageRequests(channelId: string) {
  return useVoiceStatesForChannel(channelId).filter((state) => stageRole(state) === "requested" || stageRole(state) === "invited")
    .sort((a, b) => Date.parse(a.request_to_speak_timestamp ?? "") - Date.parse(b.request_to_speak_timestamp ?? "") || a.user_id.localeCompare(b.user_id));
}

function Standing({ guildId, userId, state }: { guildId: string; userId: string; state: VoiceState }) {
  const member = useMember(guildId, userId) ?? state.member;
  const role = useAccess(() => getSortedRoles(guildId).find((entry) => member?.roles.includes(entry.id))?.name);
  if (Date.now() - timestampFromId(userId) < 7 * day) return t("VaCdhQ");
  if (!member?.joined_at) return t("CQmzib");
  if (member.roles.length) return role ?? t("97/NdO");
  return t(Date.now() - Date.parse(member.joined_at) < day ? "IKE48n" : "u0gUWt");
}

function RequestRow({ channel, stage, state }: { channel: Channel; stage: StageInstance; state: VoiceState }) {
  const { user_id: id } = state;
  const { guild_id: guildId } = stage;
  const user = useUser(id) ?? state.member?.user;
  const member = useMember(guildId, id) ?? state.member;
  const status = presenceToAvatarStatus(useStatus(id), false);
  const color = useMemberColor(guildId, id)?.color;
  const invited = stageRole(state) === "invited";
  const name = displayName(user, member) || id;
  const [settling, setSettling] = useState(true);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettling(false), 1000);
    return () => clearTimeout(timer);
  }, []);
  function change(action: "invite" | "dismiss") {
    setPending(true);
    void changeStageVoice(stage, state, action).catch(stageFailure).finally(() => setPending(false));
  }
  const label = t(invited ? "h9rsTd" : "f0T7hI");
  return <div className="stageRequest">
    <Popout position="left" spacing={16} renderPopout={({ closePopout }) => <UserPopout userId={id} guildId={guildId} onClose={closePopout} />}>
      <button type="button" className="stageRequestUser wc-focus-ring" {...participantMenuProps(channel, state)}>
        <Avatar size={40} status={status} src={user ? displayAvatarURL(user, member, guildId, false, 80) : defaultAvatarURL(id)} aria-hidden />
        <span className="stageRequestIdentity">
          <Text variant="body-md/medium" lineClamp={1} style={{ color }}>{name}</Text>
          <Text variant="body-xs/normal" lineClamp={1}><Standing guildId={guildId} userId={id} state={state} /></Text>
        </span>
      </button>
    </Popout>
    <Tooltip text={label}><Button variant="secondary" size="small" icon={MicrophoneArrowRightIcon} aria-label={label}
      disabled={invited || settling || pending} onClick={() => change("invite")} /></Tooltip>
    <Tooltip text={t("moABMy")}><Button variant="secondary" size="small" icon={XSmallIcon} aria-label={t("moABMy")}
      disabled={pending} onClick={() => change("dismiss")} /></Tooltip>
  </div>;
}

function everyoneCanRequest(channel: Channel) {
  const id = channel.guild_id ?? "";
  const rule = channel.permission_overwrites?.find((entry) => entry.id === id);
  const base = parsePermissions(getEveryoneRole(id)?.permissions);
  return hasPermission(base & ~parsePermissions(rule?.deny) | parsePermissions(rule?.allow), Permissions.REQUEST_TO_SPEAK);
}

function EveryoneRequests({ channel }: { channel: Channel }) {
  const saved = useAccess(() => everyoneCanRequest(channel));
  const [pending, setPending] = useState<boolean>();
  async function change(allowed: boolean) {
    setPending(allowed);
    try {
      await saveOverwrite(channel.id, { id: channel.guild_id ?? "", type: 0 }, { REQUEST_TO_SPEAK: allowed ? "allow" : "deny" });
    } catch (error) { stageFailure(error); } finally { setPending(undefined); }
  }
  return <label className="stageRequestToggle">
    <Text tag="span" variant="body-md/medium">{t("GYCh0W")}</Text>
    <Switch aria-label={t("GYCh0W")} checked={pending ?? saved} disabled={pending !== undefined} onChange={(value) => void change(value)} />
  </label>;
}

export function StageRequests({ channel, stage, close }: { channel: Channel; stage: StageInstance; close(): void }) {
  useEscapeLayer(close, usePhone());
  const requests = useStageRequests(channel.id);
  const channels = useCan(Permissions.MANAGE_CHANNELS, channel), roles = useCan(Permissions.MANAGE_ROLES, channel);
  return <aside className="stageRequests" aria-label={t("TYZgzW")}>
    <header>
      <HandRequestSpeakIcon size="md" />
      <Heading variant="heading-md/semibold">{t("TYZgzW")}</Heading>
      <Tooltip text={t("cpT0Cq")}><Button variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={close} /></Tooltip>
    </header>
    <Scroller>
      {(channels || roles) && <EveryoneRequests channel={channel} />}
      <Text className="stageRequestCount" variant="body-xs/semibold">{requests.length ? t("5z7q5a", { numHands: requests.length }) : t("TYZgzW")}</Text>
      {requests.map((state) => <RequestRow key={state.user_id} channel={channel} stage={stage} state={state} />)}
      {!requests.length && <div className="stageRequestsEmpty">
        <Sparkles><HandRequestSpeakIcon size="custom" width={40} height={40} /></Sparkles>
        <Text variant="body-lg/semibold" color="text-strong">{t("7R24mX")}</Text>
        <Text variant="body-sm/normal">{t("Rpr2s0")}</Text>
      </div>}
    </Scroller>
  </aside>;
}
