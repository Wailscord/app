import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, FormItem, Modal, Tooltip } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { PencilIcon } from "@/icons";
import { Markdown, parseVoiceChannelStatus } from "@/markdown";
import { computePermissions, getChannel, getGuild, getRelationship, getUser, getVoiceStatesForChannel, isBlockedOrIgnored,
  isOptInEnabled, isVoiceChannel, useChannelStore, useRelationshipStore, useUserGuildSettingsStore, useUserStore, useVoiceStateStore } from "@/stores";
import { activeChannelEvent } from "@/stores/actions/eventLifecycle";
import { useStatusGames } from "@/stores/actions/statusGames";
import { getLocalVoiceState, updateVoiceStatus, useVoiceStatusAction, useVoiceStatusChannel, VOICE_STATUS_LIMIT } from "@/stores/actions/voiceStatus";
import { useAccess } from "@/stores/channelAccess";
import type { ChannelRoom } from "@/stores/channelRooms";
import { useGuildEvents } from "@/stores/events";
import { useLurkingStore } from "@/stores/lurking";
import { currentVoiceParticipant } from "@/stores/voiceInvites";
import { assetURL } from "@/utils/cdn";
import { voiceChannelFull } from "@/utils/voiceCapacity";
import { prepareContent } from "@/views/composer/content";
import { EditInput } from "@/views/composer/EditInput";
import { openModal } from "@/views/menus/shared";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import "./voiceStatus.css";

function VoiceStatusModal({ id, close }: { id: string; close(): void }) {
  const channel = useVoiceStatusChannel(id);
  const action = useVoiceStatusAction(id);
  const [value, setValue] = useState(channel?.status ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const tooLong = value.length > VOICE_STATUS_LIMIT;
  useEffect(() => {
    if (action !== "set") close();
  }, [action, close]);
  if (!channel || action !== "set") return null;
  const { status, guild_id } = channel;
  async function submit() {
    if (pending || tooLong) return;
    if (value === (status ?? "")) return close();
    setError("");
    setPending(true);
    try {
      await updateVoiceStatus(id, { action: "set", status: prepareContent(value, guild_id ?? null) });
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPending(false);
    }
  }
  const footer = <>
    <Button variant="secondary" disabled={pending} onClick={close}>{t("ETE/oC")}</Button>
    <Button submitting={pending} disabled={tooLong} onClick={submit}>{t("XqK2I2")}</Button>
  </>;
  return <Modal className="voiceStatusModal" size="small" onClose={close} dismissable={!pending} footer={footer}
    title={<><img src={assetURL("4ed48b8404cc8dd4.svg")} alt="" />{t("5CyJBd")}</>} subtitle={t("NRBYju")}>
    <FormItem title={t("Fq5lwN")} error={error || undefined}>
      <EditInput channel={channel} mode="voiceStatus" value={value} max={VOICE_STATUS_LIMIT} disabled={pending}
        onChange={(text) => { setValue(text); setError(""); }} submit={submit} cancel={close} />
    </FormItem>
  </Modal>;
}

export function openVoiceStatus(id: string) {
  openModal((close) => <VoiceStatusModal id={id} close={close} />);
}

interface VoiceStatusProps {
  id: string;
  rooms: readonly ChannelRoom[];
  collapsed: boolean;
}

export function useChannelScreenShare(channel: Channel, enabled: boolean) {
  const hidden = useStreamerMode((s) => s.enabled);
  const states = useVoiceStateStore(() => enabled && !hidden ? getVoiceStatesForChannel(channel.id) : undefined);
  const live = () => states?.some((v) => v.guild_id === channel.guild_id && v.self_stream && currentVoiceParticipant(v) &&
    !isBlockedOrIgnored(v.user_id) && !getRelationship(v.user_id)?.is_spam_request && (getUser(v.user_id) ?? v.member?.user)) ?? false;
  useLurkingStore(live);
  useUserStore(live);
  return useRelationshipStore(live);
}

function Subtitle({ channel, children }: { channel: Channel; children: ReactNode }) {
  const [overflow, setOverflow] = useState(false);
  return <Tooltip text={children} shouldShow={overflow} delay={500} labelChild={false}>
    <span className="ch_subtitle body-xs/medium" onMouseEnter={({ currentTarget }) => {
      if (currentTarget.scrollWidth <= currentTarget.clientWidth) return setOverflow(false);
      const guild = getGuild(channel.guild_id);
      const full = guild && getLocalVoiceState(guild.id)?.channel_id !== channel.id &&
        voiceChannelFull(guild, channel, getVoiceStatesForChannel(channel.id), computePermissions(channel));
      setOverflow(!full);
    }}>{children}</span>
  </Tooltip>;
}

function EditStatus({ id, children }: { id: string; children?: ReactNode }) {
  return <button type="button" className="voiceStatus wc-focus-ring" aria-label={t("RBd5PW")}
    onClick={(event) => { event.preventDefault(); event.stopPropagation(); openVoiceStatus(id); }}>
    {children ?? <><span className="ch_subtitle body-xs/medium">{t("Mgpxiw")}</span><PencilIcon size="xxs" /></>}
  </button>;
}

function FallbackStatus({ channel, guildId, rooms, collapsed, canEdit }: Omit<VoiceStatusProps, "id"> & {
  channel: Channel; guildId: string; canEdit: boolean;
}) {
  useGuildEvents(guildId);
  const event = useAccess(() => activeChannelEvent(channel.id));
  const voice = channel.type === ChannelType.GUILD_VOICE;
  const optedIn = useUserGuildSettingsStore(() => voice && !event && collapsed && isOptInEnabled(guildId));
  const live = useChannelScreenShare(channel, optedIn);
  const hidden = useStreamerMode(hidePersonalInformation);
  const redact = useStreamerMode(hideInstantInvites);
  const text = event?.name ?? (live ? t("Pa817q") : voice && !hidden && rooms.length ? rooms.map(({ app }) => app.name).join(", ") : "");
  if (!text && !canEdit) return null;
  return <div className={text && canEdit ? "ch_linkBottom voiceStatusSwap" : "ch_linkBottom"}>
    {text && <span className="voiceStatus"><Subtitle channel={channel}>{redact ? redactInvites(text) : text}</Subtitle></span>}
    {canEdit && <EditStatus id={channel.id} />}
  </div>;
}

function VoiceChannelStatus({ id, rooms, collapsed }: VoiceStatusProps) {
  const channel = useVoiceStatusChannel(id);
  const canEdit = useVoiceStatusAction(id) === "set";
  const status = useStatusGames(channel?.status ?? "");
  const redact = useStreamerMode(hideInstantInvites);
  const nodes = useMemo(() => status ? parseVoiceChannelStatus(redact ? redactInvites(status) : status) : null, [status, redact]);
  if (!channel?.guild_id) return null;
  if (!nodes) return <FallbackStatus channel={channel} guildId={channel.guild_id} rooms={rooms} collapsed={collapsed} canEdit={canEdit} />;
  const text = <Subtitle channel={channel}><Markdown nodes={nodes} channelId={id} guildId={channel.guild_id} /></Subtitle>;
  return <div className="ch_linkBottom">
    {canEdit ? <EditStatus id={id}>{text}</EditStatus> : <span className="voiceStatus">{text}</span>}
  </div>;
}

export function VoiceStatus(props: VoiceStatusProps) {
  const channel = useChannelStore(() => getChannel(props.id));
  if (!channel?.guild_id || !isVoiceChannel(channel)) return null;
  if (channel.type === ChannelType.GUILD_STAGE_VOICE) {
    return <FallbackStatus channel={channel} guildId={channel.guild_id} rooms={props.rooms} collapsed={props.collapsed} canEdit={false} />;
  }
  return <VoiceChannelStatus {...props} />;
}

export function voiceDuration(start: string | number, now: number): string {
  const seconds = Math.max(0, Math.floor(now / 1000 - Number(start)));
  const hours = Math.floor(seconds / 3600);
  const parts = [];
  if (hours > 0) parts.push(t("xCjYxK", { hours }));
  parts.push(t("iXLF9W", { minutes: Math.floor(seconds / 60) % 60 }), t("geSp4K", { seconds: seconds % 60 }));
  return t("JQtsGh", { duration: parts.join(", ") });
}
