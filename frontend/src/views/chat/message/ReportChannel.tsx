import { useLayoutEffect, useState } from "react";
import { Heading, Text, type MenuEntry } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { FlagIcon, VoiceNormalIcon } from "@/icons";
import { t } from "@/i18n";
import { channelReport, type ChannelReportTarget, type ReportPage } from "@/stores/actions/messageReport";
import { getVisibleStage, useVisibleStage } from "@/stores/actions/stage";
import { getChannel, useChannel } from "@/stores/channel";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { getUserExperimentBucket, useExperimentStore } from "@/stores/experiments";
import { isJoinedGuild, useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { can } from "@/stores/permission";
import { getRolePreview } from "@/stores/rolePreview";
import { useStage } from "@/stores/stage";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { guildIconURL } from "@/utils";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { leaveVoice, streamConnection, useLiveVoice } from "@/views/audio/liveVoice";
import { guildAcronym } from "@/views/guilds/ordering";
import { openLeaveGuildModal } from "@/views/menus/modals";
import { openModal } from "@/views/menus/shared";
import { ReportFollowUpRow } from "./ReportFollowUps";
import { ReportDialog } from "./ReportMessage";

const liveReporting = murmurhash3("2026-12-call-live-reporting-v1");
type Review = { owner: object; target: ChannelReportTarget; connection?: AbortSignal };

function visible(id: string, guild: string) {
  const channel = getChannel(id);
  return !!channel && !getRolePreview(guild) && !channelBarrier(channel, guild);
}

function current(review: Review) {
  const { target, owner, connection } = review;
  const { channel_id: id, guild_id: guild } = target;
  if (useUserStore.getState().authSession !== owner || !useLurkingStore.getState().connected || !visible(id, guild)) return false;
  if (target.name === "stage_channel") return !!getVisibleStage(id, target.stage_instance_id, getCurrentUserId() ?? undefined);
  const channel = getChannel(id), call = useLiveVoice.getState().call;
  return !!connection && !connection.aborted && getUserExperimentBucket(liveReporting) === 1 &&
    channel?.type === ChannelType.GUILD_VOICE && can(Permissions.CONNECT, channel) && call?.channelId === id &&
    call.mediaSessionId === target.media_session_id && streamConnection(id)?.signal === connection;
}

export function useChannelReportAction(channel?: Channel): MenuEntry | undefined {
  const id = channel?.id, guild = channel?.guild_id;
  const owner = useUserStore((s) => s.authSession);
  const connected = useLurkingStore((s) => s.connected);
  const stage = useStage(id ?? "");
  const enabled = useExperimentStore(() => getUserExperimentBucket(liveReporting) === 1);
  const call = useLiveVoice((s) => enabled && s.call?.channelId === id ? s.call : null);
  const allowed = useAccess(() => !!id && !!guild && visible(id, guild));
  if (!id || !guild || !owner || !connected || !allowed) return;
  let review: Review;
  if (channel.type === ChannelType.GUILD_STAGE_VOICE && stage) {
    review = { owner, target: { name: "stage_channel", guild_id: guild, channel_id: id, stage_instance_id: stage.id } };
  } else if (channel.type === ChannelType.GUILD_VOICE && call?.phase === "connected") {
    review = { owner, connection: streamConnection(id)?.signal,
      target: { name: "voice_call", guild_id: guild, channel_id: id, media_session_id: call.mediaSessionId, location: "ChannelListVoiceChannelContextMenu" } };
  } else return;
  if (!current(review)) return;
  const onStage = review.target.name === "stage_channel";
  return { type: "item", id: onStage ? "report-stage" : "report-call", label: t(onStage ? "JGj6Ci" : "A4O3eO"),
    color: "danger", icon: onStage ? FlagIcon : undefined, action: () => {
      if (current(review)) openModal((close) => <ReportChannel review={review} close={close} />);
    } };
}

function Preview({ channel, guild, topic }: { channel: Channel; guild: Guild; topic?: string }) {
  const stage = topic != null;
  const icon = <span className="channelReportIcon">{guild.icon ? <img src={guildIconURL(guild, stage ? 32 : 80)} alt="" /> : guildAcronym(guild.name)}</span>;
  return <section>
    <Heading level={3} variant="heading-xs/medium">{t(stage ? "InbJ8x" : "EkdZ+M")}</Heading>
    <div className="channelReportCard" data-stage={stage}>
      {stage ? <>
        <div className="channelReportName">{icon}<Text variant="body-sm/normal">{guild.name}</Text></div>
        <Text variant="body-md/semibold" color="text-strong">{topic}</Text>
      </> : <>{icon}<div>
        <div className="channelReportName"><VoiceNormalIcon size="xs" /><Text variant="body-sm/semibold" color="text-strong">{channel.name}</Text></div>
        <Text variant="body-xs/medium" color="text-muted">{guild.name}</Text>
      </div></>}
    </div>
  </section>;
}

function ReportChannel({ review, close }: { review: Review; close(): void }) {
  const { target, owner } = review;
  const { channel_id: id, guild_id: guildId } = target;
  const channel = useChannel(id), guild = useGuild(guildId);
  const account = useUserStore((s) => s.authSession === owner ? s.currentUserId : null);
  const connected = useLurkingStore((s) => s.connected);
  const stage = useVisibleStage(id, target.name === "stage_channel" ? target.stage_instance_id : "", account ?? undefined);
  const access = useAccess(() => visible(id, guildId));
  const available = () => current(review);
  useExperimentStore(available);
  useLiveVoice(available);
  const valid = connected && account && access && (target.name === "stage_channel" ? stage : channel?.type === ChannelType.GUILD_VOICE);
  useLayoutEffect(() => { if (!valid) close(); }, [valid, close]);
  if (!valid || !channel || !guild) return null;
  return <ReportDialog fallback={t(stage ? "JGj6Ci" : "A4O3eO")} create={(mounted) => channelReport(target, mounted, available)}
    onClose={close} available={available()} preview={<Preview guild={guild} channel={channel} topic={stage?.topic} />}
    followUps={(page, report) => !stage && <CallActions channel={channel} guild={guild} page={page} assertCurrent={report.assertCurrent} active={available} />} />;
}

function CallActions({ channel, guild, page, assertCurrent, active }: {
  channel: Channel; guild: Guild; page: ReportPage; assertCurrent(): void; active(): boolean;
}) {
  const [left, setLeft] = useState(false);
  const offers = (type: string) => page.node.elements.some((e) => e.type === type);
  const disconnect = offers("leave_voice_call");
  const leave = offers("leave_guild") && guild.owner_id !== getCurrentUserId() && isJoinedGuild(guild.id);
  if (!disconnect && !leave) return null;
  return <section className="messageReportFollowUps">
    {disconnect && <ReportFollowUpRow title={t("UHz/AS")} description={t("TUtm8/", { channelName: channel.name ?? "" })}
      buttonText={t("6vrfgt")} danger disabled={!active()} onClick={() => { if (active()) leaveVoice(); }} />}
    {leave && <ReportFollowUpRow title={t("cU96ip")} description={t("26mR6/", { guildName: guild.name })}
      buttonText={t(left ? "9Ak99h" : "F3qExp")} disabled={left} danger onClick={() => openLeaveGuildModal(guild, assertCurrent, setLeft)} />}
  </section>;
}
