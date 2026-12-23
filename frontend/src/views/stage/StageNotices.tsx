import { useEffect, useState, type ComponentType } from "react";
import { create } from "zustand";
import { Button, Text } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { BoostGemIcon, HandRequestSpeakIcon, MicrophoneSlashIcon, PhoneHangUpIcon, type IconProps } from "@/icons";
import { proxied } from "@/platform/native";
import { useCan, useGuild, useVoiceStatesForChannel } from "@/stores";
import { readJSON, writeJSON } from "@/stores/core";
import { stageRole } from "@/stores/stage";
import { STAGE_MODERATOR } from "@/utils/permissions";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { openModal } from "@/views/menus/shared";

const artwork = "https://cdn.discordapp.com/assets/content/ef7fa86f8c519fe9764867c1ba473ee1939292fddb2c897885aab732e3bd31d2.svg";
const visited = "HasBeenInStageChannel";

const dismissedLimits = create<{ channels: ReadonlySet<string> }>(() => ({ channels: new Set() }));

export function VideoStageLimit({ channel }: { channel: Channel }) {
  const states = useVoiceStatesForChannel(channel.id);
  const guild = useGuild(channel.guild_id);
  const moderator = useCan(STAGE_MODERATOR, channel);
  const dismissed = dismissedLimits((s) => s.channels.has(channel.id));
  if (!guild || !moderator || dismissed) return null;
  const limit = guild.max_stage_video_channel_users ?? 0;
  const community = guild.features.includes("COMMUNITY");
  const video = states.some((state) => state.self_video || state.self_stream && stageRole(state) === "speaker");
  if (!video || !community && limit > 300 || states.length < limit) return null;
  const boostable = community ? limit < 10_000 : guild.premium_tier !== 3 && limit <= 150;
  const dismiss = () => dismissedLimits.setState(({ channels }) => ({ channels: new Set(channels).add(channel.id) }));
  return <div className="stageLimit">
    <BoostGemIcon size="custom" width={36} height={36} color="var(--guild-boosting-pink)" />
    <div className="stageLimitText">
      <Text variant="body-md/medium" color="text-strong">{t(boostable ? "T+zF9M" : "IZ+SVv")}</Text>
      <Text variant="body-xs/medium">{t(boostable ? "Izgpmv" : "7FHbPG")}</Text>
    </div>
    {boostable ? <>
      <Button size="small" variant="secondary" onClick={dismiss}>{t("L5eIZ2")}</Button>
      <Button size="small" onClick={() => openBoostPerks(guild.id)}>{t("Uj0md3")}</Button>
    </> : <Button size="small" onClick={dismiss}>{t("WAI6xu")}</Button>}
  </div>;
}

function Point({ icon: Icon, text, critical }: { icon: ComponentType<IconProps>; text: string; critical?: boolean }) {
  return <div className="stageWelcomePoint">
    <Icon size="custom" width={40} height={40} color={critical ? "var(--icon-feedback-critical)" : "currentColor"} />
    <Text variant="body-md/normal">{text}</Text>
  </div>;
}

function StageWelcome({ close }: { close(): void }) {
  return <IllustratedModal title={t("UVuXCs")} subtitle={null} graphic={proxied(artwork)} onClose={close}
    footer={<Button fullWidth autoFocus onClick={close}>{t("obLqZ8")}</Button>}>
    <Point icon={MicrophoneSlashIcon} text={t("sBDfo6")} critical />
    <Point icon={PhoneHangUpIcon} text={t("x58YtH")} />
    <Point icon={HandRequestSpeakIcon} text={t("XtVqla")} />
  </IllustratedModal>;
}

export function useStageWelcome() {
  const [first] = useState(() => readJSON<unknown>(visited, null) == null);
  useEffect(() => {
    if (!first || readJSON<unknown>(visited, null) != null) return;
    writeJSON(visited, Date.now());
    openModal((close) => <StageWelcome close={close} />);
  }, [first]);
}
