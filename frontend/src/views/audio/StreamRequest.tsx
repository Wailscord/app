import { useEffect, useState, type ReactNode } from "react";
import { create } from "zustand";
import { Button, Text } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { canonicalGameId, gameIsRestricted, type ApplicationRecord } from "@/discord/games";
import { hasNitroPerk } from "@/discord/nitroPerk";
import { streamDeadline, streamGame } from "@/discord/streamRequest";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { t, tx } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { AppService, NativeEvents } from "@/platform/native";
import { getLocalVoiceState, getVoiceSessionId, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getPublicActivity } from "@/stores/applications";
import { getChannel, isAgeRestrictedChannel, isCurrentChannel, isPrivateChannel, useChannel } from "@/stores/channel";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { on } from "@/stores/dispatcher";
import { getGuildExperimentBucket, getUserExperimentBucket, useExperimentBucket, useGuildExperimentBucket } from "@/stores/experiments";
import { useMember } from "@/stores/member";
import { getMessage } from "@/stores/message";
import { can } from "@/stores/permission";
import { getActivities, usePresenceStore } from "@/stores/presence";
import { isBlockedOrIgnored, useRelationship, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUser, getCurrentUserId, useCurrentUser, useUserStore } from "@/stores/user";
import { renderEmbeds, useUserSetting } from "@/stores/userSettings";
import { useVoiceStateStore } from "@/stores/voiceState";
import { murmurhash3 } from "@/utils/murmurhash";
import { displayName } from "@/utils/names";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { showsEmbeds } from "@/views/chat/constants";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { nonGameStreams } from "./AskToStream";
import { streamConnection, useLiveVoice } from "./liveVoice";
import { screenShareSupported, selectScreen, useScreenShare } from "./shareScreen";

const reminderExperiment = murmurhash3("2026-09-request-to-stream-new-entry-point");

export function validStreamRequest(message: Message, channel: Channel) {
  return message.activity?.type === 6 && !message.activity_instance && !message.message_snapshots?.length && !message.webhook_id &&
    !!message.author && !message.author.bot && !message.author.system && snowflake(message.author.id) && snowflake(message.id) &&
    channel.type !== ChannelType.GUILD_STAGE_VOICE && channel.id === message.channel_id &&
    (message.guild_id == null || channel.guild_id === message.guild_id) && showsEmbeds(message.flags) &&
    (message.application_id == null || message.application_id === message.application?.id) &&
    (message.application != null ? snowflake(message.application.id) : !!channel.guild_id && getGuildExperimentBucket(channel.guild_id, nonGameStreams) === 1);
}

export function useStreamRequestVisible(message: Message, channel: Channel) {
  const blocked = useRelationshipStore(() => !message.author || isBlockedOrIgnored(message.author.id));
  const readable = useAccess(() => canReadHistory(channel));
  const embeds = useUserSetting(renderEmbeds);
  useGuildExperimentBucket(channel.guild_id ?? "", nonGameStreams);
  return embeds && !blocked && readable && validStreamRequest(message, channel);
}

export function StreamRequestText({ message, channel }: { message: Message; channel: Channel }) {
  const member = useMember(channel.guild_id, message.author.id);
  const relationship = useRelationship(message.author.id);
  const username = displayName(message.author, member, channel.guild_id ? null : relationship);
  return message.author.id === getCurrentUserId() ? t("8B3U5O") : tx("d/qbC0", { username });
}

function localPresence(account: string, session: string, id: string, alternate?: string) {
  return getActivities(account).some(a => streamGame(a) && a.session_id === session &&
    (a.application_id === id || a.application_id === alternate));
}

async function running(account: string, session: string, app: ApplicationRecord) {
  const alternate = canonicalGameId(app);
  if (localPresence(account, session, app.id, alternate)) return true;
  if (await AppService.runningGame(account, session, app.id)) return true;
  return !!alternate && alternate !== app.id && await AppService.runningGame(account, session, alternate);
}

function useRunningGame(app: ApplicationRecord | undefined, account: string, session: string | undefined) {
  const auth = useUserStore(s => s.authSession);
  const local = usePresenceStore(() => !!session && !!app && localPresence(account, session, app.id, canonicalGameId(app)));
  const [active, setActive] = useState<{ app: ApplicationRecord; session: string; auth: object }>();
  useEffect(() => {
    setActive(undefined);
    if (!app || !session || !auth || local) return;
    let version = 0;
    const refresh = () => {
      const revision = ++version;
      void running(account, session, app).catch(() => false).then(yes => {
        if (revision === version) setActive(yes ? { app, session, auth } : undefined);
      });
    };
    const off = NativeEvents.onGameApplications(refresh);
    refresh();
    return () => { version++; off(); };
  }, [app, session, account, auth, local]);
  return local || !!active && active.app === app && active.auth === auth && active.session === session;
}

export function streamDenial(channel: Channel, expires: number) {
  if (expires <= Date.now()) return "u4QmWl";
  const call = useLiveVoice.getState().call;
  if (useScreenShare.getState().phase !== "idle" || getLocalVoiceState(channel.guild_id)?.self_stream) return "P0wwmM";
  if (call?.channelId !== channel.id || call.phase !== "connected" || getLocalVoiceState(channel.guild_id)?.channel_id !== channel.id) return "qRXats";
  if (!call.canShare || (!isPrivateChannel(channel) && !can(Permissions.STREAM, channel))) return "fac+eE";
  if (!screenShareSupported()) return "GFr0GR";
}

interface Reminder { message: Message; until: number }
const useReminder = create<{ current?: Reminder }>(() => ({}));
function dismiss() { useReminder.setState({ current: undefined }); }

on<Message>("MESSAGE_CREATE", message => {
  if (message.activity?.type !== 6 || getUserExperimentBucket(reminderExperiment) !== 1) return;
  const account = getCurrentUserId(), channel = getChannel(message.channel_id);
  if (!account || !channel || !validStreamRequest(message, channel) || !canReadHistory(channel) || !renderEmbeds() ||
      isBlockedOrIgnored(message.author.id) || message.author.id === account || !message.mentions.some(m => m.id === account) ||
      !streamConnection(channel.id) || streamDeadline(message.id) <= Date.now()) return;
  useReminder.setState({ current: { message, until: Date.now() + 30_000 } });
});
on<{ id: string }>(["MESSAGE_DELETE", "MESSAGE_UPDATE"], ({ id }) => {
  if (useReminder.getState().current?.message.id === id) dismiss();
});
on<{ ids: string[] }>("MESSAGE_DELETE_BULK", ({ ids }) => {
  const active = useReminder.getState().current;
  if (active && ids.includes(active.message.id)) dismiss();
});
on(["READY", "LOGOUT", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], dismiss);

export function useStreamAction(message: Message, channel: Channel, app?: ApplicationRecord, reminder?: Reminder) {
  const me = useCurrentUser();
  const account = me?.id ?? "";
  const auth = useUserStore(s => s.authSession);
  const session = useVoiceSessionId();
  const expires = streamDeadline(message.id);
  const denial = () => streamDenial(channel, expires);
  useLiveVoice(denial);
  useVoiceStateStore(denial);
  useScreenShare(denial);
  const disabled = useAccess(denial);
  const own = account === message.author.id;
  useDeadline(!own && expires > Date.now() ? expires : Infinity);
  const playing = useRunningGame(!own && !disabled ? app : undefined, account, session);
  const modal = useExperimentBucket("2026-09-request-to-stream-go-live-modal") === 1;
  const reason = disabled ?? (app && !playing ? "43zohO" : undefined);
  const freePremium = !!(((me?.flags ?? 0) | (me?.public_flags ?? 0)) & 3) || me?.personal_connection_id != null;
  const start = app && modal && !((me?.premium_type === 2 || freePremium) && hasNitroPerk(me, 10));
  const label = reason ? t(reason) : t(start ? "K0spYL" : "5+172e");
  const signal = !own && !reason ? streamConnection(channel.id)?.signal : undefined;
  const current = () => {
    if (!signal || signal.aborted || !session || !auth || document.hidden || getVoiceSessionId() !== session ||
        useUserStore.getState().authSession !== auth || getCurrentUserId() !== account || !isCurrentChannel(channel) ||
        !renderEmbeds() || !canReadHistory(channel) || isBlockedOrIgnored(message.author.id) || denial()) return false;
    const row = reminder ? useReminder.getState().current === reminder && reminder.until > Date.now() && reminder.message : getMessage(channel.id, message.id);
    if (!row || row.author.id !== message.author.id || !validStreamRequest(row, channel) || row.application?.id !== app?.id) return false;
    return !app || getPublicActivity(app.id) === app && !gameIsRestricted(app, getCurrentUser()?.nsfw_allowed === true && (isPrivateChannel(channel) || isAgeRestrictedChannel(channel)));
  };
  const open = async () => {
    if (!session || !current()) return;
    if (app && (!await running(account, session, app).catch(() => false) || !current())) return;
    selectScreen(channel.id);
    if (useReminder.getState().current?.message.id === message.id) dismiss();
  };
  return { label, disabled: !!reason, own, open };
}

function Prompt({ reminder, channel }: { reminder: Reminder; channel: Channel }) {
  const { message } = reminder;
  const visible = useStreamRequestVisible(message, channel);
  const app = usePublicActivity(visible ? message.application?.id : undefined);
  const me = useCurrentUser();
  const username = displayName(message.author, useMember(channel.guild_id, message.author.id));
  const allowed = !!app && !!me && !gameIsRestricted(app, me.nsfw_allowed === true && (isPrivateChannel(channel) || isAgeRestrictedChannel(channel)));
  const action = useStreamAction(message, channel, allowed ? app : undefined, reminder);
  if (!visible || !allowed || action.disabled || action.own) return null;
  return <section className="streamRequestPrompt" role="status">
    <div><Text variant="body-sm/medium" color="text-strong">{t("nAyuPp")}</Text>
      <button className="wc-focus-ring" type="button" aria-label={t("WAI6xu")} onClick={dismiss}><XSmallIcon size="xs" /></button></div>
    <Text color="text-muted" lineClamp={2} variant="body-sm/normal">{tx("EuarXc", { username, usernameHook: (text: ReactNode, key: string) => <Text key={key} tag="span" variant="body-sm/semibold" color="text-default">{text}</Text> })}</Text>
    <Button size="small" fullWidth onClick={event => { if (event.isTrusted) void action.open(); }}>{t("TFn1fS", { gameName: app.name })}</Button>
  </section>;
}

export function StreamRequestReminder({ channelId }: { channelId: string }) {
  const reminder = useReminder(s => s.current);
  const channel = useChannel(channelId);
  const sharing = useScreenShare(s => s.phase !== "idle");
  useEffect(() => {
    if (!reminder) return;
    if (sharing || reminder.message.channel_id !== channelId) { dismiss(); return; }
    const timer = setTimeout(dismiss, Math.max(0, reminder.until - Date.now()));
    return () => clearTimeout(timer);
  }, [reminder, sharing, channelId]);
  useEffect(() => () => dismiss(), [channelId]);
  return reminder && channel && !sharing && reminder.message.channel_id === channelId && !!reminder.message.application &&
    <Prompt key={reminder.message.id} channel={channel} reminder={reminder} />;
}
