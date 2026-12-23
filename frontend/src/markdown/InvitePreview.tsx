import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Anchor, Button, Modal, Spinner, Text } from "@/components/common";
import { mainActivitySupported } from "@/discord/mainActivity";
import { ChannelType, type User } from "@/discord/types";
import { t, tx, type TagHandler } from "@/i18n";
import { channelPath, getRoute, navigate, navigateToInviteChannel } from "@/router";
import { getCurrentUserId, useChannel, useCurrentUser, useGuild, useMember } from "@/stores";
import { InviteUnusable, inviteActivity, joinInvite, previewInvite, sameInviteTarget, usableInvite, type Invite, type InviteActivity } from "@/stores/actions/guilds";
import { openDiscoveryScreening } from "@/stores/actions/lurking";
import { DiscordAPIError } from "@/stores/actions/messages";
import { atGuildLimit, inviteErrorText, transientInviteFailure, underageForServer } from "@/stores/inviteErrors";
import { friendInviter, friendInviteDM, useFriendInvite } from "@/stores/friendInvites";
import { inviteVoiceTarget, voiceInviteChannel, type VoiceInviteTarget } from "@/stores/voiceInvites";
import { inviteEvent } from "@/stores/eventInvites";
import type { ScheduledEvent } from "@/stores/events";
import { isCurrentMessageInvite } from "@/stores/messageInvites";
import { isJoinedGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { useMessageApplication } from "@/views/chat/accessories/AppDirectoryEmbeds";
import { InviteExpiry } from "@/views/chat/accessories/InviteExpiry";
import { InviteRoles } from "@/views/chat/accessories/InviteRoles";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { acceptsApplications, useScreeningStore } from "@/stores/actions/memberScreening";
import { guildIconURL, userAvatarURL } from "@/utils/cdn";
import { displayName, userTag } from "@/utils/names";
import { NitroWheelIcon } from "@/icons";
import { openAgeGate } from "@/views/authentication/AgeGate";
import { openServerCapUpsell } from "@/views/guilds/ServerCapUpsell";
import { fullTimestamp } from "@/utils/dates";
import { openAcceptedEventDetails } from "@/views/events/InvitedEventDetails";
import { openAcceptedActivity } from "./activityInvite";
import { openAcceptedFriendDM } from "./inviteDestination";
import { openVoiceInvite } from "./voiceInvite";
import { InviteCounts, inviteHeadline } from "./InviteSummary";
import { InviteJoinSettings, joinSettings, saveJoinSettings, type JoinSettings } from "./InviteJoinSettings";

const articleLink: TagHandler = (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor>;

interface Props {
  code: string;
  expectedGuildId?: string;
  eventId?: string;
  expectedInvite?: Invite;
  fromMessage?: boolean;
  voiceIntent?: "join" | "visit";
  eventIntent?: "join" | "view";
  account: string;
  close(): void;
}

function useInvitePreview({ code, account, close, expectedGuildId, expectedInvite, fromMessage, eventId }: Props) {
  const [preview, setPreview] = useState<{ invite: Invite; activity?: InviteActivity; signal: AbortSignal; current(): boolean; available(): boolean }>();
  const [error, setError] = useState<ReactNode>("");
  const [failure, setFailure] = useState<"expired" | "transient">();
  const [status, setStatus] = useState<"joining" | "opening" | "accepted">();
  const overlay = useRef<AbortController | null>(null);
  const generation = useLurkingStore((state) => state.generation);
  const authSession = useUserStore((s) => s.authSession);
  const currentUserId = useUserStore((s) => s.currentUserId);
  const [opened] = useState(() => ({ generation, authSession, account, sessionId: useLurkingStore.getState().sessionId }));
  function current() {
    return opened.account === account && account === getCurrentUserId() && opened.authSession === useUserStore.getState().authSession &&
      opened.generation === useLurkingStore.getState().generation;
  }
  useLayoutEffect(() => {
    if (!current()) { close(); return; }
    const controller = new AbortController();
    overlay.current = controller;
    setPreview(undefined);
    setFailure(undefined);
    setError("");
    setStatus(undefined);
    void previewInvite(code, eventId ?? expectedInvite?.guild_scheduled_event?.id).then((value) => {
      if (controller.signal.aborted || !current()) return;
      const activity = inviteActivity(value, code);
      const protectedInvite = activity || fromMessage || value.roles?.length || friendInviter(value) || inviteVoiceTarget(value) || inviteEvent(value);
      const available = () => usableInvite(value) && (!fromMessage || !!expectedInvite && isCurrentMessageInvite(expectedInvite)) &&
        (!protectedInvite || !!authSession && !!opened.sessionId && opened.sessionId === useLurkingStore.getState().sessionId);
      if (!available() || (expectedGuildId && value.guild?.id !== expectedGuildId) || (value.target_type === 2 && !activity) ||
        (expectedInvite && !sameInviteTarget(expectedInvite, value))) setFailure("expired");
      else setPreview({ invite: value, activity, signal: controller.signal, current, available });
    }, (reason: unknown) => {
      if (!controller.signal.aborted && current()) setFailure(transientInviteFailure(reason) ? "transient" : "expired");
    });
    return () => controller.abort();
  }, [code, account, currentUserId, generation, authSession, expectedGuildId, expectedInvite, fromMessage, eventId]);
  return { preview, failure, status, setStatus, error, setError, cancel: () => overlay.current?.abort() };
}

function ActivityDetails({ activity, channel }: { activity: InviteActivity; channel: Invite["channel"] }) {
  const app = useMessageApplication(activity.applicationId);
  const name = app?.id === activity.applicationId && mainActivitySupported(app, false) ? app.name : t("IC5Ann");
  return <>
    <Text variant="heading-xl/semibold" color="text-strong"><bdi>{name}</bdi></Text>
    <Text variant="body-sm/normal">{activity.applicationId}</Text>
    <Text variant="body-sm/normal"><bdi>{channel?.name || t("GK18KJ")}</bdi> ({activity.channelId})</Text>
  </>;
}

function FailedInvite({ transient, close }: { transient: boolean; close: () => void }) {
  return <Modal title={t(transient ? "mDFGFj" : "u9zxnX")} subtitle={t(transient ? "fEptJP" : "FWkU6P")} size="small" onClose={close}
    footer={<Button autoFocus onClick={close}>{t("wcqOoF")}</Button>} />;
}

function FriendDetails({ inviter, pending }: { inviter: User; pending: boolean }) {
  return <div className="contentInvite">
    <img width={64} height={64} src={userAvatarURL(inviter, false, 128)} alt="" />
    <Text variant="heading-xl/semibold" color="text-strong">{t("4aF92R", { username: displayName(inviter) })}</Text>
    <Text variant="body-md/normal" color="text-subtle"><bdi>{userTag(inviter)}</bdi></Text>
    <Text variant="body-sm/normal" color="text-subtle">{inviter.id}</Text>
    {pending && <Text>{tx("Quj7HX", { username: displayName(inviter) })}</Text>}
  </div>;
}

function DestinationDetails({ invite, activity, voice, event }: { invite: Invite; activity?: InviteActivity; voice?: VoiceInviteTarget; event?: ScheduledEvent }) {
  const { guild, channel } = invite;
  return <div className="contentInvite">
    {!event && inviteHeadline(invite) && <Text variant="body-md/normal" color="text-subtle">{inviteHeadline(invite)}</Text>}
    {guild?.icon && <img width={64} height={64} src={guildIconURL(guild, 128)} alt="" />}
    {activity ? <ActivityDetails activity={activity} channel={channel} /> : <Text variant="heading-xl/semibold" color="text-strong">{guild?.name || channel?.name || (invite.inviter ? displayName(invite.inviter) : t("e5y+gm"))}</Text>}
    {activity && <><Text variant="body-md/normal" color="text-subtle">{t("3gg9fF")}</Text>
      <Text variant="body-lg/normal" color="text-strong"><bdi>{guild?.name}</bdi></Text></>}
    {event && <>
      <Text><bdi>{event.name}</bdi> ({event.id})</Text>
      <Text variant="body-sm/normal">{fullTimestamp(event.scheduled_start_time)}</Text>
      <Text variant="body-sm/normal">{event.entity_metadata?.location || event.channel_id}</Text>
    </>}
    {voice && <Text variant="body-sm/normal"><bdi>{channel?.name}</bdi> ({voice.channelId})</Text>}
    {voice?.guest && <Text variant="body-sm/normal" color="text-subtle">{t("/FeTK6")}</Text>}
    {voice?.streamUserId && <Text variant="body-sm/normal"><bdi>{invite.target_user?.username}</bdi> ({voice.streamUserId})</Text>}
    <InviteRoles roles={invite.roles} />
    <InviteExpiry invite={invite} />
    <InviteCounts invite={invite} />
  </div>;
}

function guardConfirmation(preview: NonNullable<ReturnType<typeof useInvitePreview>["preview"]>, origin: ReturnType<typeof getRoute>) {
  return () => {
    if (!preview.available() || ((friendInviter(preview.invite) || inviteVoiceTarget(preview.invite)?.streamUserId) &&
      hidePersonalInformation(useStreamerMode.getState()))) throw new Error(t("kux01N"));
    if (preview.signal.aborted || !preview.current() || getRoute() !== origin) {
      throw new DOMException("The Discord session changed", "AbortError");
    }
  };
}

function useInviteDestination(invite: Invite | undefined, account: string, guest: boolean) {
  const guild = invite?.guild;
  const group = !guild && invite?.channel?.type === ChannelType.GROUP_DM ? invite.channel : undefined;
  const server = useGuild(guild?.id);
  const dm = useChannel(group?.id);
  const joined = isJoinedGuild(guild?.id) || !!dm;
  const application = useScreeningStore((s) => guild && s.requests.get(guild.id));
  const member = useMember(guild?.id, account);
  const grant = joined && invite?.roles?.some((role) => !member?.roles.includes(role.id));
  const screening = !guest && guild && (member?.pending || (!joined && application)) ? guild : undefined;
  return { guild, group, server, joined, grant, screening };
}

function ServerLimit() {
  return <button type="button" className="contentInviteLimit wc-focus-ring" onClick={openServerCapUpsell}>
    <NitroWheelIcon size="md" /><Text variant="body-sm/medium">{t("4/W4Pz")}</Text><Text variant="body-sm/semibold" color="text-link">{t("b6KOkI")}</Text>
  </button>;
}

export function InvitePreview(props: Props) {
  const { code, account, close } = props;
  const { preview, failure, status, setStatus, error, setError, cancel } = useInvitePreview(props);
  const invite = preview?.invite;
  const activity = preview?.activity;
  const voice = inviteVoiceTarget(invite);
  const event = inviteEvent(invite);
  const { inviter, blocked, friend, dm: friendChannel } = useFriendInvite(invite);
  const privateMode = useStreamerMode(hidePersonalInformation);
  const unavailable = blocked || ((!!inviter || !!voice?.streamUserId) && privateMode);
  const ownLink = inviter?.id === account;
  const { guild, group, server, joined, grant, screening } = useInviteDestination(invite, account, !!voice?.guest);
  const me = useCurrentUser();
  const username = me ? displayName(me) : "";
  const joining = status === "joining" || status === "opening";
  const [chosen, setChosen] = useState<JoinSettings>();
  const customizes = guild != null && !joined && !voice?.guest && !screening;
  const settings = chosen ?? joinSettings(invite?.approximate_member_count);
  const full = customizes && atGuildLimit();

  async function accept() {
    if (!preview || status || preview.signal.aborted || !preview.current()) return;
    const { invite, signal, current } = preview;
    const origin = getRoute();
    const assertCurrent = guardConfirmation(preview, origin);
    setError("");
    setStatus("joining");
    try {
      assertCurrent();
      if (inviter && friend) {
        if (!friendChannel || friendInviteDM(inviter.id) !== friendChannel) throw new Error(t("kux01N"));
        navigate(channelPath(null, friendChannel));
      } else if (screening) {
        navigate(`/member-verification/${screening.id}`);
      } else {
        const result = !activity && !grant && (joined || (voice && voiceInviteChannel(voice))) ? invite : await joinInvite(
          code, guild?.id, group?.id, { invite, fromMessage: props.fromMessage, assertCurrent });
        assertCurrent();
        if (customizes) void saveJoinSettings(guild.id, settings).catch(() => undefined);
        if (event || voice || activity || (inviter && result.channel)) setStatus("opening");
        if (event) await openAcceptedEventDetails(result, event, account, signal, props.eventIntent === "join");
        else if (voice) await openVoiceInvite(result, voice, account, signal, props.voiceIntent !== "visit");
        else if (activity) await openAcceptedActivity(result, activity, account, signal);
        else if (inviter && result.channel) await openAcceptedFriendDM(inviter.id, result.channel.id, account, signal);
        else if (guild && result.show_verification_form) openDiscoveryScreening(guild.id, code);
        else if (guild) navigateToInviteChannel(guild.id, result.channel);
        else if (group) navigate(channelPath(null, group.id));
      }
      if (!signal.aborted) close();
    } catch (err) {
      if (signal.aborted || !current()) return;
      if (getRoute() !== origin) { close(); return; }
      if (underageForServer(err)) openAgeGate("join");
      setError(err instanceof DiscordAPIError || !(err instanceof Error) || err instanceof InviteUnusable ? inviteErrorText(err, articleLink) : err.message);
      setStatus((step) => step === "opening" ? "accepted" : undefined);
    }
  }
  const title = event ? event.event.name : voice ? t(voice.streamUserId ? "wS+5Wb" : "gpqgah") : inviter ? t(ownLink ? "eQyu1F" : "PYJHW6")
    : invite ? t(activity && joined ? "ENSuN3" : grant ? "/3vIRd" : group ? "3p3/BK" : "1ckx+P") : t(error ? "kux01N" : "e/6Ogt");
  const action = event ? (props.eventIntent === "join" ? "gpqgah" : joined ? "3xjX0U" : "XpeFYr")
    : voice ? (props.voiceIntent === "visit" ? "3xjX0U" : "gpqgah") : inviter ? (friend ? "xhxnPn" : "ib7Ng1")
    : screening ? "h3aGmv" : grant ? "MMlhsr" : joined ? (activity ? "e/6Ogt" : server ? "RGgqm1" : "ZXxLQg")
    : acceptsApplications(guild) && !((invite?.flags ?? 0) & 8) ? "7XdMW2" : "e/6Ogt";
  if (failure) return <FailedInvite transient={failure === "transient"} close={close} />;
  const plain = action === "e/6Ogt" && !inviter;
  const dismissable = !joining || !!activity || status === "opening";
  return <Modal title={title} size="small" dismissable={dismissable} onClosing={cancel} onClose={close} footer={<>
    <Button variant="link" onClick={() => { cancel(); close(); }} disabled={!dismissable}>{t(status === "opening" || status === "accepted" ? "ti7FrI" : plain ? "ndsK4Z" : "4gTnU0")}</Button>
    {invite && !unavailable && status !== "accepted" && <>
      {plain && activity && <Button variant="secondary" disabled={joining || full} onClick={() => void accept()}>{t("eylRaY")}</Button>}
      <Button submitting={joining} disabled={joining || full || ownLink || (friend && !friendChannel)}
        onClick={() => void accept()}>{full ? t("ZNCziL") : !plain ? t(action) : activity ? t("RscU7I") : t("9sWQNT", { usernameHook: settings.nickname.trim() || username })}</Button>
    </>}
  </>}>
    {unavailable ? <Text role="alert">{t("kux01N")}</Text> : inviter ? <FriendDetails inviter={inviter} pending={!friend && !ownLink} />
      : invite ? <DestinationDetails invite={invite} activity={activity} voice={voice} event={event?.event} /> : !error && <Spinner />}
    {invite && customizes && !unavailable && <InviteJoinSettings invite={invite} value={settings} onChange={setChosen} disabled={joining} />}
    {full && <ServerLimit />}
    {error && <Text color="text-feedback-critical" role="alert">{error}</Text>}
  </Modal>;
}
