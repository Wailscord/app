import { useState } from "react";
import { Text, cx } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { ArrowSmallRightIcon, CircleCheckIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { isForumLike, useChannel, useGuild } from "@/stores";
import { getMemberActions, useMemberActions, type MemberActions } from "@/stores/actions/memberActions";
import { ChannelIcon } from "./ChannelIcon";
import { guideThumbnail } from "./guideMedia";
import "./newMemberActionBar.css";

const VIEW = 0;
type Step = MemberActions["steps"][number];

function StepIcon({ step }: { step: Step }) {
  const channel = useChannel(step.channelId);
  const guild = useGuild(channel?.guild_id);
  const image = step.emoji && guideThumbnail({ channel_id: step.channelId, emoji: step.emoji }, true);
  return image ? <img src={image} width={24} height={24} alt="" /> : channel && guild && <ChannelIcon channel={channel} guild={guild} />;
}

function NextStep({ step }: { step: Step }) {
  const channel = useChannel(step.channelId);
  return <button type="button" className="memberActionBanner next wc-focus-ring" onClick={() => {
    if (channel) navigate(channelPath(channel.guild_id ?? null, channel.id));
  }}>
    <StepIcon step={step} />
    <span className="memberActionText">
      <Text tag="span" variant="body-md/semibold" color="text-strong">{t("/beONw", { step: step.title })}</Text>
      <Text tag="span" variant="body-xs/normal">{t("MkzlDL", { channelName: channel ? `#${channel.name ?? ""}` : t("J90oLW") })}</Text>
    </span>
    <span className="memberActionArrow"><ArrowSmallRightIcon size="xs" color="white" /></span>
  </button>;
}

function StepBar({ channel, guildId }: { channel: Channel; guildId: string }) {
  const entry = useMemberActions(() => getMemberActions(guildId));
  useMemberActions((state) => state.v);
  const step = entry?.steps.find(({ channelId }) => channelId === channel.id);
  const completed = entry?.completed.has(channel.id) ?? false;
  const [wasOpen] = useState(!completed);
  if (!entry || !step) return null;
  const next = entry.steps.find(({ channelId }) => channelId !== channel.id && !entry.completed.has(channelId));
  if (completed && !wasOpen) return null;
  if (step.type === VIEW && !(completed && next)) return null;
  return <div className={cx("memberActionBar", isForumLike(channel) && "forum")} role="status">
    {completed && next ? <NextStep step={next} /> : <div className="memberActionBanner">
      <StepIcon step={step} />
      <span className="memberActionText">
        <Text tag="span" variant="body-md/semibold" color="text-strong">{step.title}</Text>
        <Text tag="span" variant="body-xs/normal" color="text-muted">{t("ElGg8+")}</Text>
      </span>
      {completed && <CircleCheckIcon size="custom" width={20} height={20} color="var(--status-positive)" />}
    </div>}
  </div>;
}

export function NewMemberActionBar({ channel }: { channel: Channel }) {
  return channel.guild_id ? <StepBar key={channel.id} channel={channel} guildId={channel.guild_id} /> : null;
}
