import { useEffect } from "react";
import type { MenuEntry } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { MobilePhoneControllerIcon, PlaystationNeutralIcon, XboxNeutralIcon } from "@/icons";
import { openConnectionAuthorization } from "@/stores/actions/connections";
import { isVoiceChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { consoleVoiceState, disconnectConsole, loadConsoleAccounts, useConsole, type Console, type ConsoleAccount } from "@/stores/gameConsole";
import { getGuild } from "@/stores/guild";
import { can, computePermissions } from "@/stores/permission";
import { getCurrentUserId } from "@/stores/user";
import { getVoiceStatesForChannel, useVoiceStateStore } from "@/stores/voiceState";
import { Permissions } from "@/utils/permissions";
import { voiceChannelFull } from "@/utils/voiceCapacity";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { PlayStationTransfer, warnPushToTalk, XboxTransfer } from "./ConsoleDialogs";
import { report } from "./notifications";
import { openModal } from "./shared";

const labels: Record<Console, { here: MessageKey; join: MessageKey }> = {
  xbox: { here: "qVE/VF", join: "E8euSk" }, playstation: { here: "vzfxmY", join: "QxEYDj" },
};

function joinHere(channel: Channel) {
  const request = voiceJoinRequest(channel.id);
  if (request) joinVoiceShortcut(request);
}

async function takeBack(channel: Channel, join: (channel: Channel) => void) {
  const me = getCurrentUserId();
  await disconnectConsole();
  const gone = () => !getVoiceStatesForChannel(channel.id).some((voice) => voice.user_id === me);
  if (gone()) { join(channel); return; }
  const stop = () => { clearTimeout(timer); off(); };
  const off = useVoiceStateStore.subscribe(() => { if (gone()) { stop(); join(channel); } });
  const timer = setTimeout(stop, 10_000);
}

function startTransfer(channel: Channel, { type, linked }: ConsoleAccount) {
  if (!linked) { report(openConnectionAuthorization(type)); return; }
  const Dialog = type === "xbox" ? XboxTransfer : PlayStationTransfer;
  openModal((close) => <Dialog channel={channel} close={close} />);
  warnPushToTalk(type);
}

function blocked(channel: Channel) {
  const guild = getGuild(channel.guild_id);
  if (!guild) return false;
  const voices = getVoiceStatesForChannel(channel.id), me = getCurrentUserId();
  return !can(Permissions.CONNECT, channel) ||
    !voices.some((voice) => voice.user_id === me) && voiceChannelFull(guild, channel, voices, computePermissions(channel));
}

export function useConsoleEntries(channel: Channel | undefined, join: (channel: Channel) => void = joinHere): MenuEntry[] {
  const accounts = useConsole((state) => state.accounts);
  const callable = !!channel && channel.type !== ChannelType.GUILD_STAGE_VOICE &&
    (isVoiceChannel(channel) || channel.type === ChannelType.DM || channel.type === ChannelType.GROUP_DM);
  useConsole((state) => state.v);
  const remote = useVoiceStateStore(() => consoleVoiceState()?.channel_id);
  const local = useLiveVoice((state) => state.call?.channelId);
  const disabled = useAccess(() => !channel || blocked(channel));
  useEffect(() => {
    if (callable && !accounts) void loadConsoleAccounts().catch((error: unknown) => console.error("[console] accounts failed", error));
  }, [callable, accounts]);
  if (!callable) return [];
  if (remote === channel.id) return [{ type: "item", id: "handoff", label: t("PlwgdU"), icon: MobilePhoneControllerIcon, disabled,
    action: () => report(takeBack(channel, join)) }];
  return (accounts ?? []).map((account) => ({
    type: "item", id: `transfer-${account.type}-${account.id}`, disabled,
    label: t(labels[account.type][local === channel.id ? "here" : "join"]),
    icon: account.type === "xbox" ? XboxNeutralIcon : PlaystationNeutralIcon,
    action: () => startTransfer(channel, account),
  }));
}
