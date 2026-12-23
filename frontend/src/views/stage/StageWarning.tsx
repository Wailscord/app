import { Avatar, Button, Modal, Popout, Scroller, Text } from "@/components/common";
import { ChannelType, type Channel, type VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { DenyIcon, EyeSlashIcon, MicrophoneIcon } from "@/icons";
import { getChannel, useUser, useVoiceStateStore, useVoiceStatesForChannel } from "@/stores";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { computePermissions } from "@/stores/permission";
import { getRelationship, useRelationshipStore } from "@/stores/relationship";
import type { RestrictedPeers } from "@/stores/sharedSpaces";
import { stageRole } from "@/stores/stage";
import { defaultAvatarURL, displayName, hasPermission, STAGE_MODERATOR, userAvatarURL } from "@/utils";
import { restrictedPeers } from "@/views/audio/voicePeers";
import "./stageWarning.css";

function summary(peers: RestrictedPeers, compact: boolean) {
  let blocked = 0;
  for (const kind of peers.values()) if (kind === "blocked") blocked++;
  const mixed = blocked > 0 && blocked < peers.size;
  const text = mixed ? t("P/KFXz") : t(blocked ? compact ? "6Tcdt7" : "28qZMU" : "Ri3o33", { number: peers.size });
  return { blocked, mixed, text };
}

function Peer({ channel, state, blocked, compact }: { channel: Channel; state: VoiceState; blocked: boolean; compact: boolean }) {
  const id = state.user_id;
  const user = useUser(id) ?? state.member?.user;
  const relationship = useRelationshipStore(() => getRelationship(id));
  const speaker = stageRole(state) === "speaker";
  const moderator = useAccess(() => !compact && !speaker && hasPermission(computePermissions(channel, id), STAGE_MODERATOR));
  const variant = compact ? "body-sm/normal" : "body-md/normal";
  return <div className="stageWarningUser">
    <div className="stageWarningAvatar">
      <Avatar size={32} src={user ? userAvatarURL(user, false, 32) : defaultAvatarURL(id)} aria-hidden />
      {!compact && speaker && <MicrophoneIcon size="xs" className="stageWarningMic" />}
    </div>
    <div className="stageWarningIdentity">
      <div className="stageWarningLine">
        <Text variant={variant}>{displayName(user, null, relationship) || id}</Text>
        {user?.discriminator && <Text variant={variant} color="text-subtle">#{user.discriminator}</Text>}
      </div>
      <div className="stageWarningLine">
        <Text variant="body-xs/normal" color={blocked ? "text-feedback-critical" : "text-default"}>{t(blocked ? "4bDptI" : "tFY5Zb")}</Text>
        {!compact && <Text variant="body-xs/normal" color="text-muted">| {t(speaker ? "LqMmG2" : moderator ? "GMZqSi" : "suRApw")}</Text>}
      </div>
    </div>
  </div>;
}

function Participants({ channel, peers, compact = false }: { channel: Channel; peers: RestrictedPeers; compact?: boolean }) {
  const states = useVoiceStatesForChannel(channel.id);
  const rows = states.filter(s => peers.has(s.user_id));
  rows.sort((a, b) => Number(peers.get(a.user_id) === "ignored") - Number(peers.get(b.user_id) === "ignored") ||
    Number(stageRole(b) === "speaker") - Number(stageRole(a) === "speaker") ||
    Number(a.self_mute) - Number(b.self_mute) || Number(b.self_video) - Number(a.self_video));
  return rows.map(state => <Peer key={state.user_id} channel={channel} state={state} blocked={peers.get(state.user_id) === "blocked"} compact={compact} />);
}

export function StageJoinWarning({ channel, peers, confirm, close }: {
  channel: Channel; peers: RestrictedPeers; confirm(): void; close(): void;
}) {
  const { blocked, mixed, text } = summary(peers, false);
  return <Modal title={t(mixed ? "Uzdyho" : blocked ? "HviVA9" : "wvygk8", { number: peers.size })}
    subtitle={text} className="stageJoinWarning" onClose={close} footer={<>
      <Button fullWidth variant="secondary" onClick={close}>{t("CZGqeT")}</Button>
      <Button fullWidth onClick={confirm}>{t("mbD50D")}</Button>
    </>}>
    <Participants channel={channel} peers={peers} />
  </Modal>;
}

export function StageWarningNotice({ channelId, guildId }: { channelId: string; guildId: string }) {
  const channel = useAccess(() => {
    const current = getChannel(channelId);
    if (current?.guild_id === guildId && current.type === ChannelType.GUILD_STAGE_VOICE && !channelBarrier(current, guildId)) return current;
  });
  const select = () => channel && restrictedPeers(channelId);
  useVoiceStateStore(select);
  const peers = useRelationshipStore(select);
  if (!channel || !peers?.size) return null;
  const { blocked, text } = summary(peers, true);
  return <div className="stageWarningNotice">
    {blocked ? <DenyIcon size="lg" color="var(--icon-feedback-critical)" /> : <EyeSlashIcon size="lg" />}
    <Text variant="body-xs/normal">{text}</Text>
    <Popout position="left" align="bottom" renderPopout={() => <Scroller className="stageWarningPopout">
      <Participants channel={channel} peers={peers} compact />
    </Scroller>}>
      <button type="button" className="wc-focus-ring">{t("rUEjBe")}</button>
    </Popout>
  </div>;
}
