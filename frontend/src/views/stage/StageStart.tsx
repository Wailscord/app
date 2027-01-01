import { useId, useState, type ComponentType } from "react";
import { Button, Checkbox, Clickable, cx, Heading, Modal, Text, TextInput } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { CalendarIcon, ChevronSmallRightIcon, MicrophoneIcon, StageIcon, type IconProps } from "@/icons";
import { proxied } from "@/platform/native";
import { useCan, useVoiceStatesForChannel } from "@/stores";
import { eventLocations } from "@/stores/actions/events";
import { saveStage, useStageAge } from "@/stores/actions/stage";
import { useAccess } from "@/stores/channelAccess";
import { getGuild } from "@/stores/guild";
import { getMemberList } from "@/stores/memberList";
import type { StageInstance } from "@/stores/stage";
import { Permissions, STAGE_MODERATOR } from "@/utils/permissions";
import { joinStage } from "@/views/audio/GuildVoiceJoin";
import { ChannelEventNotice } from "@/views/events/ChannelEventNotice";
import { openEventCreator } from "@/views/events/EventEditor";
import { openModal } from "@/views/menus/shared";
import { RoomAvatars, useRoomNames } from "@/views/audio/RoomLobby";
import { refreshed } from "@/stores/copyRefresh";
import { waitingSummary } from "./stageText";
import { StageWarningNotice } from "./StageWarning";

const artwork = "https://cdn.discordapp.com/assets/content/ef7fa86f8c519fe9764867c1ba473ee1939292fddb2c897885aab732e3bd31d2.svg";

export function StageOption({ icon: Icon, tone, title, description, highlight, run }: {
  icon: ComponentType<IconProps>; tone?: "start" | "schedule"; title: string; description: string; highlight?: boolean; run(): void;
}) {
  return <Clickable className={cx("stageOption wc-focus-ring", highlight && "highlighted")} onClick={run}>
    <span className="stageOptionIcon" data-tone={tone}><Icon size="custom" width={20} height={20} color="currentColor" /></span>
    <span className="stageOptionText">
      <Heading level={3} variant="heading-sm/semibold">{title}</Heading>
      <Text variant="body-xs/normal" color="text-strong">{description}</Text>
    </span>
    <ChevronSmallRightIcon size="xs" color="currentColor" />
  </Clickable>;
}

export function StartStageOption({ channel, highlight }: { channel: Channel; highlight?: boolean }) {
  const { teen } = useStageAge();
  if (teen) return null;
  return <StageOption icon={StageIcon} tone="start" highlight={highlight} title={t(refreshed("OYbHfv", "kmsxjw"))} description={t("yXwLMQ")}
    run={() => openStageTopic(channel)} />;
}

export function StageStart({ channel, onContinue }: { channel: Channel; onContinue(): void }) {
  const states = useVoiceStatesForChannel(channel.id);
  const names = useRoomNames(channel, states);
  const guildId = channel.guild_id ?? "";
  const schedules = useAccess(() => eventLocations(guildId).length > 0);
  return <div className="stageStart scroller-thin">
    <div className="stageStartTitle">
      <Heading variant="heading-xxl/medium">{t("QGnDLs")}</Heading>
      <Heading level={3} variant="heading-lg/medium">{t("djfK36")}</Heading>
    </div>
    <ChannelEventNotice channel={channel} dismissable={false} />
    <StartStageOption channel={channel} />
    {schedules && <StageOption icon={CalendarIcon} tone="schedule" title={t("60lJ0C")} description={t("EYn7/y")}
      run={() => openEventCreator(guildId)} />}
    <StageOption icon={MicrophoneIcon} title={t("jMLfp/")} description={t("Vd/rEX")} run={onContinue} />
    {names.length > 0 && <div className="stageWaitingPeople">
      <RoomAvatars channel={channel} states={states.slice(0, 3)} size={16} />
      <Text variant="body-sm/normal">{waitingSummary(names)}</Text>
    </div>}
  </div>;
}

function notifiesByDefault(guildId: string) {
  const count = getMemberList(guildId, "everyone")?.memberCount ?? getGuild(guildId)?.member_count;
  return count != null && count <= 50_000;
}

function StageTopic({ channel, stage, close }: { channel: Channel; stage?: StageInstance; close: () => void }) {
  const formId = useId();
  const canNotify = useCan(Permissions.MENTION_EVERYONE, channel);
  const allowed = useCan(STAGE_MODERATOR, channel);
  const [topic, setTopic] = useState(stage?.topic ?? "");
  const [notify, setNotify] = useState(() => notifiesByDefault(channel.guild_id ?? ""));
  const [saving, setSaving] = useState(false);
  const [hint, setHint] = useState(false);
  const [error, setError] = useState<string>();
  async function save() {
    if (!topic.trim() || saving) return;
    if (stage?.privacy_level === 1 && topic.length < 20 && !hint) return setHint(true);
    setSaving(true);
    setError(undefined);
    try {
      const saved = await saveStage(channel.id, stage, topic, notify && canNotify);
      if (!stage) joinStage(channel, saved.id, { host: true });
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("+XstB0"));
      setSaving(false);
    }
  }
  const input = !stage && canNotify && <Checkbox checked={notify} disabled={saving} onChange={setNotify}>{t("Pe+Pwp")}</Checkbox>;
  const footer = <>
    <Button variant="secondary" disabled={saving} onClick={close}>{t("ETE/oC")}</Button>
    <Button form={formId} type="submit" submitting={saving} disabled={!allowed || !topic.trim()}>{t(stage ? "K344S7" : "s8mM8A")}</Button>
  </>;
  const form = <>
    {!stage && channel.guild_id && <StageWarningNotice channelId={channel.id} guildId={channel.guild_id} />}
    <form id={formId} className="stageForm" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <TextInput autoFocus required label={t("5FPBOB")} placeholder={t("ZwWruY")} value={topic} onChange={setTopic} maxLength={120}
        autoComplete="off" error={error} helperText={hint ? t("AqTyaR") : undefined} />
    </form>
  </>;
  if (stage) return <Modal title={t("YPdQOp")} subtitle={t(refreshed("I+9bLx", "Igz4Uk"))} size="small" onClose={close} dismissable={!saving} footer={footer}>{form}</Modal>;
  return <IllustratedModal title={t("DDF0cJ")} subtitle={t("bqQIwa")} graphic={proxied(artwork)} onClose={close} dismissable={!saving} footerInput={input} footer={footer}>{form}</IllustratedModal>;
}

export function openStageTopic(channel: Channel, stage?: StageInstance) {
  openModal((close) => <StageTopic channel={channel} stage={stage} close={close} />);
}
