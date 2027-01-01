import { useEffect, useState } from "react";
import { Button, Checkbox, Modal, Popout } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import type { Channel, Guild } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import {
  computePermissions, getGuild, getVoiceStatesForChannel, isThread, useRelationshipStore, useVoiceStateStore,
} from "@/stores";
import { useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { useAccess } from "@/stores/channelAccess";
import { useEventVersion, type ScheduledEvent } from "@/stores/events";
import { useStageStore } from "@/stores/stage";
import { voiceChannelFull } from "@/utils/voiceCapacity";
import { GuildVerification } from "@/views/guilds/GuildVerification";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { openModal } from "@/views/menus/shared";
import { setLocalPrefs, useLocalPrefs } from "@/views/settings/prefs";
import { voiceVerification } from "./calls";
import { eventMatches, promoteHost, startVoice, switchSource, switchVoice, useLiveVoice } from "./liveVoice";
import type { RoomEntry } from "./living/room";
import { reviewVoicePeers } from "./VoicePeerWarning";
import { needsPeerReview, type StageReview } from "./voicePeers";
import { useVoiceSession } from "./VoicePanel";
import { enterVoiceThread } from "./VoiceThreadJoin";
import { voiceJoinRequest, type VoiceJoinTarget } from "./voiceTargets";

const FULL_ARTWORK = "https://discord.com/assets/3ca8e729f3fc7da5.svg";

interface EventJoin {
  event: ScheduledEvent;
  host?: boolean;
  onJoin?(): void;
}

interface JoinProps extends VoiceJoinTarget {
  room?: RoomEntry;
  target?: EventJoin;
  host?: boolean;
  backstage?: true;
  background?: boolean;
  silentEntrance?: boolean;
}

function SwitchPrompt({ channel, confirm, close }: { channel: Channel; confirm(): void; close(): void }) {
  const checked = useLocalPrefs((s) => s.disableVoiceChannelChangeAlert);
  return <Modal title={t("0LZN5F")} subtitle={tx("vA+uEs", { channel: channel.name ?? t("KNJ6Vq") })} onClose={close}
    footerInput={<Checkbox checked={checked} labelType="secondary" onChange={(value) => setLocalPrefs({ disableVoiceChannelChangeAlert: value })}>{t("JdIQ/Y")}</Checkbox>}
    footer={<>
      <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
      <Button onClick={(e) => {
        if (e.isTrusted && !e.currentTarget.closest(".exiting")) confirm();
      }}>{t("cY+Oob")}</Button>
    </>} />;
}

type Prompt = "switch" | "full" | "verification";

function promptFor({ channel, source }: JoinProps, confirmed: boolean): Prompt | undefined {
  const guild = getGuild(channel.guild_id);
  if (!guild || voiceVerification(channel)) return "verification";
  if (voiceChannelFull(guild, channel, getVoiceStatesForChannel(channel.id), computePermissions(channel))) return "full";
  if (source && !confirmed && source.channel_id !== guild.afk_channel_id && !useLocalPrefs.getState().disableVoiceChannelChangeAlert) return "switch";
}

function join(props: JoinProps, confirmed = false, request?: Shortcut): Prompt | undefined {
  const approved = confirmed || (!props.stageId && needsPeerReview(props.channel));
  const prompt = promptFor(props, approved);
  if (prompt) return prompt;
  const resolve = request ?? voiceJoinRequest(props.channel.id);
  if (!resolve) return;
  const { target } = props;
  reviewVoicePeers(() => {
    const latest = resolve();
    if (!latest || latest.stageId !== props.stageId || latest.source?.channel_id !== props.source?.channel_id ||
        promptFor(latest, approved) || (target && !eventMatches(target.event, latest.channel.id, latest.stageId))) return;
    return latest;
  }, (current, stageReview) => {
    const latest = current();
    if (!latest) return;
    if (isThread(latest.channel)) void enterVoiceThread(current, connect);
    else connect({ ...latest, target }, stageReview);
  });
}

export function joinStartedEvent(channel: Channel, event: ScheduledEvent, stageId?: string) {
  join({ channel, stageId, target: { event, host: !!stageId } });
}

export function joinStage(channel: Channel, stageId: string, options: Pick<JoinProps, "host" | "backstage">) {
  const { call } = useLiveVoice.getState();
  if (call?.channelId === channel.id) {
    if (options.backstage) useLiveVoice.setState({ call: { ...call, backstage: true } });
    else if (options.host) promoteHost(channel, stageId);
    return;
  }
  const resolve = voiceJoinRequest(channel.id);
  joinVoiceShortcut(() => {
    const latest = resolve?.();
    if (latest?.stageId === stageId) return { ...latest, ...options };
  }, true);
}

function connect({ channel, stageId, source, target, background, silentEntrance, room, backstage, host = target?.host }: JoinProps, stageReview?: StageReview) {
  const options = { stageId, stageReview, event: target?.event, silentEntrance, room, backstage, host };
  if (!source) {
    startVoice(channel, stageId ? "stage" : "join", options);
    if (useLiveVoice.getState().call?.channelId === channel.id) target?.onJoin?.();
    return;
  }
  void switchVoice(source, channel, { ...options, background }).then(target?.onJoin).catch((err: unknown) => {
    showToast(err instanceof Error ? err.message : t("M7LDmE"), { kind: "error" });
  });
}

function stageGrowth(guild: Guild | undefined): "7FHbPG" | "tJmOuw" | "8/uDSF" {
  if (!guild) return "7FHbPG";
  const limit = guild.max_stage_video_channel_users ?? 0, community = guild.features.includes("COMMUNITY"), top = guild.premium_tier === 3;
  if (community && top) return limit < 10_000 ? "tJmOuw" : "7FHbPG";
  return community ? limit < 10_000 ? "8/uDSF" : "7FHbPG" : !top && limit <= 150 ? "8/uDSF" : "7FHbPG";
}
function FullPrompt({ stageId, guildId, close }: { stageId?: string; guildId?: string; close(): void }) {
  if (!stageId || !guildId) return <Modal size="small" title={t("elyVbv")} subtitle={t("nIeRep")}
    onClose={close} footer={<Button autoFocus onClick={close}>{t("BddRzS")}</Button>} />;
  const growth = stageGrowth(getGuild(guildId));
  return <IllustratedModal title={t("pqPQL0")} subtitle={t(growth)} graphic={proxied(FULL_ARTWORK)} onClose={close} footer={growth === "8/uDSF" ? <>
    <Button variant="secondary" onClick={close}>{t("f3Pet9")}</Button>
    <Button variant="expressive" autoFocus onClick={() => { close(); openBoostPerks(guildId); }}>{t("Uj0md3")}</Button>
  </> : <Button autoFocus onClick={close}>{t("NX+WJN")}</Button>} />;
}

type Shortcut = () => JoinProps | undefined;

function ShortcutPrompt({ request, prompt, close }: { request: Shortcut; prompt: Prompt; close(): void }) {
  const destination = () => request()?.channel;
  useVoiceSessionId();
  useEventVersion();
  useLiveVoice(destination);
  useVoiceStateStore(destination);
  useRelationshipStore(destination);
  useStageStore(destination);
  const channel = useAccess(destination);
  const block = useAccess(() => channel && voiceVerification(channel));
  useEffect(() => { if (!channel || (prompt === "verification" && !block)) close(); }, [channel, prompt, block, close]);
  if (!channel) return null;
  if (block && channel.guild_id) return <Modal aria-label={t("6zY8BI")} onClose={close}>
    <GuildVerification guildId={channel.guild_id} block={block} close={close} />
  </Modal>;
  if (prompt === "verification") return null;
  if (prompt === "full") return <FullPrompt stageId={request()?.stageId} guildId={request()?.channel.guild_id} close={close} />;
  return <SwitchPrompt channel={channel} close={close} confirm={() => {
    close();
    joinVoiceShortcut(request, true);
  }} />;
}

export function joinVoiceShortcut(request: Shortcut, confirmed = false) {
  const target = request();
  if (!target) return;
  const prompt = join(target, confirmed, request);
  if (prompt) openModal((close) => <ShortcutPrompt request={request} prompt={prompt} close={close} />);
}

function JoinButton(props: JoinProps & { disabled: boolean }) {
  const { channel, stageId, disabled, target } = props;
  const [dialog, setDialog] = useState<{ prompt: Prompt; request: Shortcut }>();
  const close = () => setDialog(undefined);
  const block = useAccess(() => voiceVerification(channel));
  function start(e: React.MouseEvent) {
    if (!e.isTrusted) return;
    const resolve = voiceJoinRequest(channel.id);
    if (!resolve) return;
    const request = () => {
      const current = resolve();
      if (!current || current.stageId !== stageId || current.source?.channel_id !== props.source?.channel_id ||
          (target && !eventMatches(target.event, channel.id, stageId))) return;
      return { ...current, target };
    };
    const current = request();
    if (!current) return;
    const prompt = join(current, false, request);
    if (prompt) setDialog({ prompt, request });
  }
  const button = target ? <Button variant="success" size="small" disabled={disabled} onClick={block ? undefined : start}>
    {t(stageId ? "ZYO5OK" : "nxUtoQ")}
  </Button> : <Button variant="overlay-primary" disabled={disabled} onClick={block ? undefined : start}>
    {t(stageId ? "7vb2cc" : "96ANUN")}
  </Button>;
  const guildId = channel.guild_id;
  if (guildId && block) return <Popout position="top" ignoreModalClicks renderPopout={({ closePopout }) =>
    <GuildVerification guildId={guildId} block={block} close={closePopout} />}>
    {button}
  </Popout>;
  return <>
    {button}
    {dialog && !disabled && <ShortcutPrompt {...dialog} close={close} />}
  </>;
}

export function useGuildVoiceJoin(channel: Channel, stageId?: string, target?: EventJoin) {
  const { active, busy } = useVoiceSession(channel.id);
  const sessionId = useVoiceSessionId();
  const select = () => busy && !active ? switchSource() : undefined;
  useVoiceStateStore(select);
  useRelationshipStore(select);
  const source = useAccess(select);
  const blocked = busy && !source;
  const key = `${source?.session_id}:${source?.channel_id}:${channel.id}:${stageId}:${target?.event.scheduled_start_time}`;
  const button = <JoinButton key={key} channel={channel} stageId={stageId} source={source} disabled={blocked || !sessionId} target={target} />;
  return { active, busy: blocked, button };
}
