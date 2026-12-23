import { useLayoutEffect, useState } from "react";
import { useModalOpen } from "@/components/common/Modal";
import type { MainActivityApplication, MainActivityPrompt } from "@/discord/mainActivity";
import { t } from "@/i18n";
import { AppService } from "@/platform/native";
import type { MainActivityLaunch } from "@/stores/actions/mainActivity";
import { getChannel, useChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { currentChannelActivity, useChannelActivity } from "@/stores/channelActivity";
import { useGuild } from "@/stores/guild";
import { can } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { ActivityInviteForm } from "@/views/menus/InviteFriends";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { inviteToParty } from "./activityInvite";
import { PartyPicker } from "./PartyPicker";

interface Props {
  host: string;
  app: MainActivityApplication;
  launch: MainActivityLaunch;
  prompt: Extract<MainActivityPrompt, { type: "activityInvite" | "partyInvite" }>;
  check(): void;
  onClose(): void;
}

export function MainActivityInvite(props: Props) {
  const modal = useModalOpen();
  const [busy] = useState(modal || document.hidden);
  const privateMode = useStreamerMode(hidePersonalInformation);
  const denied = busy || privateMode && props.prompt.type === "partyInvite";
  const { onClose } = props;
  useLayoutEffect(() => {
    if (denied) onClose();
  }, [denied, onClose]);
  if (denied) return null;
  return props.prompt.type === "activityInvite" ? <RoomInvite {...props} /> : <PartyInvite {...props} />;
}

function RoomInvite({ app, host, prompt, launch, check, onClose }: Props) {
  const channel = useChannel(launch.destination?.channelId);
  const guild = useGuild(launch.destination?.guildId);
  const { joined, target } = useChannelActivity(app, channel?.id);
  const allowed = useAccess(() => !!channel && can(Permissions.CREATE_INSTANT_INVITE, channel));
  const valid = joined && allowed && guild && channel && guild.id === channel.guild_id &&
    (!launch.destination?.instanceId || target?.instanceId === launch.destination.instanceId);
  useLayoutEffect(() => {
    if (!valid) onClose();
  }, [valid, onClose]);
  if (!valid) return null;
  return <ActivityInviteForm name={app.name} guild={guild} channel={channel} onClose={onClose} create={async (options) => {
    check();
    const current = getChannel(channel.id);
    if (document.hidden || current !== channel || !can(Permissions.CREATE_INSTANT_INVITE, current) ||
      !currentChannelActivity(app, current).joined) throw new Error(t("RiiKV0"));
    const code = await AppService.createMainActivityInvite(host, prompt.requestId, options);
    check();
    return code;
  }} />;
}

function PartyInvite({ app, host, prompt, launch, check, onClose }: Props) {
  return <PartyPicker account={launch.accountId} app={app} onClose={onClose}
    send={(row) => inviteToParty(host, prompt.requestId, launch.accountId, row, check)} />;
}
