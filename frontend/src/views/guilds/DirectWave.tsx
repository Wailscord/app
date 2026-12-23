import { Button, Tooltip } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import type { Channel, User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { directWave, directWaveWindow } from "@/stores/actions/directWave";
import { useChannel } from "@/stores/channel";
import { useLurkingStore } from "@/stores/lurking";
import { useChannelMessages } from "@/stores/message";
import { useReadStateStore } from "@/stores/readState";
import { useRelationship } from "@/stores/relationship";
import { useRestrictedHours } from "@/stores/restrictedHours";
import { useCurrentUser, useUser, useUserStore } from "@/stores/user";

interface Props {
  channel: Channel;
  user?: User;
  name: string;
  fallback: React.ReactNode;
  plated?: boolean;
}

export function DirectWave({ channel, user, name, fallback, plated }: Props) {
  const window = user && name ? directWaveWindow(channel) : undefined;
  if (!user || !window) return fallback;
  return <RecentWave channel={channel} user={user} name={name} fallback={fallback} plated={plated} {...window} />;
}

function RecentWave({ channel, user, name, fallback, plated, start, end }: Props & { user: User; start: number; end: number }) {
  const now = Date.now();
  useDeadline(now < start ? start : now < end ? end : Infinity);
  useChannel(channel.id);
  useChannelMessages(channel.id);
  useReadStateStore((s) => s.states.get(channel.id)?.lastMessageId);
  useRelationship(user.id);
  useUser(user.id);
  useCurrentUser();
  useUserStore((s) => s.authSession);
  useLurkingStore((s) => s.connected && s.sessionId);
  useRestrictedHours((s) => s.active);
  const wave = directWave(channel, user);
  if (!wave) return fallback;
  return <div className="dm_waveButton">
    <Tooltip text={t("m0zYbV", { username: name })}>
      <Button size="small" variant={plated ? "overlay-secondary" : "secondary"} onMouseDown={(event) => event.stopPropagation()}
        onClick={async (event) => {
          event.preventDefault();
          event.stopPropagation();
          const error = await wave((id) => navigate(channelPath(null, id)));
          if (error) showToast(t(error), { kind: "error" });
        }}>{t("pVlP58")}</Button>
    </Tooltip>
  </div>;
}
