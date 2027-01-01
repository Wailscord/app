import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Avatar, Button, Checkbox, Clickable, EmptyState, Modal, SearchBar, Text, Tooltip } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronSmallDownIcon, CircleErrorIcon, SettingsIcon } from "@/icons";
import {
  getChannel, getEveryoneRole, getFriendNickname, getGuildChannels, getSelectedChannelId, isThread, useActivities, useChannelStore, useCurrentUser, useGuild,
  useMemberStore, useRelationshipStore, useSortedRoles, useStatus, useVoiceStateStore,
} from "@/stores";
import { channelInviteRules, inviteRoleAllowed, type ChannelInviteOptions, bypassApplications } from "@/stores/actions/channelInvitePolicy";
import { inviteTargets, sendInviteLink, type InviteTarget } from "@/stores/actions/inviteFriends";
import { canInviteTo, createInvite, inviteLink, type InviteOptions } from "@/stores/actions/invites";
import { DiscordAPIError } from "@/stores/actions/messages";
import { getRoleAccess } from "@/stores/actions/roles";
import { useAccess } from "@/stores/channelAccess";
import { computePermissions } from "@/stores/permission";
import { getStage, useStageStore } from "@/stores/stage";
import { loadUserAffinities, useUserAffinities } from "@/stores/userAffinities";
import { getDiscoverableVoiceState } from "@/stores/voiceState";
import { channelIconURL, userAvatarURL } from "@/utils/cdn";
import { privateChannelName, userName, userTag } from "@/utils/names";
import { useWatching } from "@/views/audio/watchStream";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { InviteLimit } from "@/views/guilds/ChannelInvites";
import { activityIcon, activityText, displayActivities } from "@/views/members/activity";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { CopyField } from "@/views/guilds/settings/CopyField";
import { ControlField } from "@/views/guilds/settings/fields";
import { ToggleSetting } from "@/views/settings/ui";
import { InviteControls, InviteLimits } from "./InviteModal";
import { ModalList } from "./ModalList";
import { openModal } from "./shared";
import "./modals.css";
import "./inviteFriends.css";

interface InviteFriendsProps {
  guild: Guild;
  channel?: Channel;
  eventId?: string;
  streamer?: string;
  application?: InvitedApplication;
  onClose(): void;
}

interface InvitedApplication { name: string; create(options: InviteOptions): Promise<string> }

const week = 604800;

export function expiryText(age: number, numUses: number) {
  if (!age) return numUses ? t("yJnTxI", { numUses }) : t("QrHBnC");
  if (age === 1800) return numUses ? t("eDRWJK", { numUses }) : t("/WbTXD");
  if (age < 86400) return numUses ? t("NgZgAB", { numHours: age / 3600, numUses }) : t("ZVdJMy", { numHours: age / 3600 });
  return numUses ? t("TfuB9B", { numDays: age / 86400, numUses }) : t("T96qss", { numDays: age / 86400 });
}

export function inviteDestination(guild: Guild, channel?: Channel) {
  let current = channel ?? getChannel(getSelectedChannelId());
  if (current && isThread(current)) current = getChannel(current.parent_id);
  if (current?.guild_id === guild.id && canInviteTo(guild.id, current)) return current;
  const channels = getGuildChannels(guild.id);
  if (current?.type === ChannelType.GUILD_CATEGORY) {
    const child = channels.find((entry) => entry.parent_id === current.id && canInviteTo(guild.id, entry));
    if (child) return child;
  }
  return channels.find((entry) => entry.type === ChannelType.GUILD_TEXT && canInviteTo(guild.id, entry)) ??
    channels.find((entry) => canInviteTo(guild.id, entry));
}

interface Link { code?: string; error?: unknown; busy: boolean }

function useInviteLink(guild: Guild, channel: Channel | undefined, streamer: string | undefined, application?: InvitedApplication) {
  const [link, setLink] = useState<Link>({ busy: !!channel });
  const request = useRef(0);
  async function generate(options: ChannelInviteOptions, fresh = true) {
    if (!channel) return;
    const id = ++request.current;
    setLink((current) => ({ code: fresh ? undefined : current.code, busy: true }));
    const stream = streamer ? { target_type: 1, target_user_id: streamer } as const : {};
    try {
      const invite = application ? { code: await application.create({ max_age: options.max_age, max_uses: options.max_uses, temporary: options.temporary }) } : await createInvite(guild.id, channel.id, { ...options, ...stream, ...(fresh ? {} : { validate: null }) });
      if (id === request.current) setLink({ code: invite.code, busy: false });
    } catch (error) {
      if (id === request.current) setLink({ error, busy: false });
    }
  }
  useEffect(() => () => { request.current++; }, []);
  return { link, generate };
}

function useTargets(guild: Guild, channel: Channel | undefined, query: string, streaming: boolean) {
  const revision = [
    useChannelStore((s) => s.v), useRelationshipStore((s) => s.v), useVoiceStateStore((s) => s.v), useMemberStore((s) => s.v), useUserAffinities((s) => s.v),
  ].join();
  return useMemo(() => inviteTargets(guild, channel, query, streaming), [guild, channel, query, streaming, revision]);
}

function UserStatus({ id, tag }: { id: string; tag: string }) {
  const activity = displayActivities(useActivities(id))[0];
  const voice = useVoiceStateStore(() => getChannel(getDiscoverableVoiceState(id)?.channel_id));
  const text = voice?.name ?? (activity && activityText(activity).text);
  const Icon = voice ? channelTypeIcon(voice) : activity && activityIcon(activity);
  return <div className="inviteTargetStatus">
    {Icon && <Icon size="custom" width={12} height={12} color={voice ? "var(--status-online)" : "currentColor"} />}
    <Text variant={text ? "body-xs/medium" : "body-xs/normal"} color={text ? "text-status-online" : "text-muted"} lineClamp={1}>{text ?? tag}</Text>
  </div>;
}

function InviteRow({ target, code }: { target: InviteTarget; code: string }) {
  const { user, group, member } = target;
  const id = useId();
  const status = useStatus(user?.id ?? "");
  const [state, setState] = useState<"sending" | "sent">();
  const name = user ? getFriendNickname(user.id) ?? userName(user) : group ? privateChannelName(group, group.recipients ?? []) : target.id;
  return <li className="inviteTarget" data-member={member || undefined}>
    {user ? <Avatar size={32} src={userAvatarURL(user, false, 64)} status={status === "offline" ? undefined : presenceToAvatarStatus(status, false)} aria-hidden /> :
      group && <Avatar size={32} src={channelIconURL(group, 64)} aria-hidden />}
    <div className="inviteTargetName">
      <Text id={`${id}-name`} tag="strong" variant="body-md/semibold" lineClamp={1}>{name}</Text>
      {user && <UserStatus id={user.id} tag={userTag(user)} />}
    </div>
    {member ? <Text variant="body-sm/medium" color="text-muted">{t("u1sEfz")}</Text> :
      <Button id={`${id}-send`} variant="secondary" size="small" aria-labelledby={`${id}-send ${id}-name`} submitting={state === "sending"} disabled={state === "sent"}
        onClick={() => { setState("sending"); void sendInviteLink(target, code).then((sent) => setState(sent ? "sent" : undefined)); }}>
        {t(state === "sent" ? "dVT149" : "jYnGPG")}</Button>}
  </li>;
}

function TargetSection({ title, targets, code }: { title: string; targets: InviteTarget[]; code: string }) {
  const [open, setOpen] = useState(true);
  if (!targets.length) return null;
  return <section>
    <button type="button" className="inviteSection wc-focus-ring" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Text tag="span" variant="body-sm/medium" color="text-muted">{title}</Text><ChevronSmallDownIcon size="md" />
    </button>
    {open && <ul>{targets.map((target) => <InviteRow key={target.id} target={target} code={code} />)}</ul>}
  </section>;
}

function Targets({ targets, code, voice }: { targets: InviteTarget[]; code?: string; voice: boolean }) {
  if (!targets.length) return <EmptyState className="inviteEmpty" title={t("ojoWgX")} />;
  if (!code) return <EmptyState className="inviteEmpty" title={t("hzPwGG")} />;
  if (!voice) return <ul>{targets.map((target) => <InviteRow key={target.id} target={target} code={code} />)}</ul>;
  const invitable = targets.map((target) => target.member ? { ...target, member: false } : target);
  return <>
    <TargetSection title={t("y29JXs")} targets={invitable.filter((_, i) => targets[i].member)} code={code} />
    <TargetSection title={t("Sd8Ixw")} targets={invitable.filter((_, i) => !targets[i].member)} code={code} />
  </>;
}

function modalTitle({ guild, channel, eventId, streamer, application }: InviteFriendsProps): { title: string; subtitle?: ReactNode } {
  if (guild.features.includes("HUB")) return { title: t("WhR38i"), subtitle: t("Ed4BMs") };
  const title = application ? t("ZdK3dW", { applicationName: application.name }) : streamer ? t("6VQaqd") : eventId ? t("JKV4FL") : channel?.type === ChannelType.GUILD_STAGE_VOICE ? t("zTrsH0") : t("NvVBJU", { name: guild.name });
  if (!channel) return { title };
  const Icon = channelTypeIcon(channel, guild);
  return { title, subtitle: tx("MkSwTR", { channelName: channel.name ?? "", channelNameHook: (children, key) =>
    <span key={key} className="inviteDestination"><Icon size="xs" />{children}</span> }) };
}

function linkLabel({ channel, eventId, streamer, application }: InviteFriendsProps) {
  return t(streamer ? "1b9neu" : application ? "iI1gMg" : eventId ? "KaWCyD" : channel?.type === ChannelType.GUILD_STAGE_VOICE ? "2frWa3" : "MLkj7N");
}

interface LinkFieldProps { guild: Guild; value?: string; link: Link; footer?: ReactNode; bypass?: ReactNode; onClose(): void }
function LinkField({ guild, value, link, footer, bypass, onClose }: LinkFieldProps) {
  const hidden = useStreamerMode(hideInstantInvites);
  const { error } = link;
  return <div className="inviteLink">
    <CopyField value={value ?? ""} hiddenText={hidden ? t("6HzNgZ") : undefined} label={t("Sx/qvk")} />
    {bypass}
    {footer && <Text variant="body-xs/normal" color="text-muted">{footer}</Text>}
    {error !== undefined && <Text role="alert" variant="body-xs/normal" color="text-feedback-critical">
      {error instanceof DiscordAPIError && error.code === 30016 ? <InviteLimit guildId={guild.id} onClose={onClose} /> :
        !hidden && error instanceof Error ? error.message : t("eAn6z2")}
    </Text>}
  </div>;
}

function InviteSettings({ guild, channel, options, busy, basic, save, back }: {
  basic: boolean; guild: Guild; channel: Channel; options: ChannelInviteOptions; busy: boolean; save(options: ChannelInviteOptions): void; back(): void;
}) {
  const [draft, setDraft] = useState(options);
  const permissions = useAccess(() => computePermissions(guild));
  const rules = channelInviteRules(guild, channel, getEveryoneRole(guild.id), permissions);
  const sorted = useSortedRoles(guild.id);
  const access = getRoleAccess(guild.id);
  const roles = access ? sorted.filter((role) => inviteRoleAllowed(access, role)) : [];
  const change = (patch: Partial<ChannelInviteOptions>) => setDraft((current) => ({ ...current, ...patch }));
  return <Modal title={t("Atdlyu")} onClose={back} footer={<>
    <Button variant="secondary" onClick={back}>{t("ETE/oC")}</Button>
    <Button submitting={busy} onClick={() => { save(draft); back(); }}>{t("pz1lRG")}</Button>
  </>}>
    <div className="inviteSettings">
      <InviteLimits options={draft} maxAge={rules.maxAge} busy={busy} change={change} />
      <InviteControls settings={basic ? undefined : { rules: { ...rules, bypass: false }, roles }} options={draft} busy={busy} change={change} />
    </div>
  </Modal>;
}

function useDefaultOptions(guild: Guild, channel: Channel | undefined): ChannelInviteOptions {
  const permissions = useAccess(() => computePermissions(guild));
  const rules = channel && channelInviteRules(guild, channel, getEveryoneRole(guild.id), permissions);
  return { max_age: rules?.initialAge ?? week, max_uses: 0, temporary: false, flags: 0 };
}

function shareText(owner: boolean, streamer?: string, application?: InvitedApplication) {
  return t(application ? "ueCrHB" : streamer ? "CXpS1I" : owner ? "HFbByJ" : "ueBhA9");
}

function InviteFriends(props: InviteFriendsProps) {
  const { guild, channel, eventId, streamer, application, onClose } = props;
  const me = useCurrentUser();
  const defaults = useDefaultOptions(guild, channel);
  const [options, setOptions] = useState(defaults);
  const [query, setQuery] = useState("");
  const [settings, openSettings] = useState(false);
  const { link, generate } = useInviteLink(guild, channel, streamer, application);
  const targets = useTargets(guild, channel, query, !!streamer);
  const stageCode = useStageStore(() => channel && getStage(channel.id)?.invite_code);
  const all = useTargets(guild, channel, "", !!streamer);
  const [populated, setPopulated] = useState(all.length > 0);
  if (all.length && !populated) setPopulated(true);
  useEffect(() => { void generate(options, false); void loadUserAffinities(); }, []);
  const vanity = !channel ? guild.vanity_url_code ?? undefined : undefined;
  const code = link.code ?? stageCode ?? vanity;
  const suffix = eventId ? `?event=${eventId}` : "";
  const shared = code && `${code}${suffix}`;
  const permissions = useAccess(() => computePermissions(guild));
  const rules = channel && channelInviteRules(guild, channel, getEveryoneRole(guild.id), permissions);
  if (settings && channel) return <InviteSettings guild={guild} channel={channel} options={options} busy={link.busy} basic={!!application} back={() => openSettings(false)}
    save={(next) => { setOptions(next); void generate(next); }} />;
  const never = options.max_age === 0;
  const expiry = vanity ? populated && t("0M2U95") : link.code && <>{expiryText(options.max_age, options.max_uses)}{populated && <>{" "}
    <button type="button" className="guilds-inlineLink wc-focus-ring" onClick={() => openSettings(true)}>{t("VNe8P/")}</button></>}</>;
  const flags = options.flags ?? 0;
  const bypass = rules?.bypass && !application && <ToggleSetting title={t("1i1bUl")} subtitle={t("jvd/LF")} disabled={link.busy}
    value={!!(flags & bypassApplications)} onChange={() => {
      const next = { ...options, flags: flags ^ bypassApplications };
      setOptions(next);
      void generate(next);
    }} />;
  const field = <LinkField bypass={bypass} guild={guild} value={shared && inviteLink(shared)} link={link} footer={expiry} onClose={onClose} />;
  const { title, subtitle } = modalTitle(props);
  return <Modal title={title} subtitle={subtitle} onClose={onClose} className={populated ? "listModal" : undefined}>
    {populated ? <>
      <div className="modalListControls"><SearchBar size="md" autoFocus query={query} onChange={setQuery} onClear={() => setQuery("")} placeholder={t("CmSHYx")} aria-label={t("CmSHYx")} />
      {rules?.restricted && !guild.features.includes("HUB") && <Text className="inviteRestricted" variant="body-xs/normal"><CircleErrorIcon size="custom" width={12} height={12} color="var(--yellow-300)" />{t("x1SQZb")}</Text>}</div>
      <ModalList key={query ? "search" : "all"} className="inviteTargets"><Targets targets={targets} code={shared} voice={channel?.type === ChannelType.GUILD_VOICE} /></ModalList>
      <div className="modalListPreview"><ControlField label={linkLabel(props)}>{field}</ControlField></div>
    </> : <>
      <Text className="inviteShare" variant="body-sm/normal" color="text-subtle">{shareText(guild.owner_id === me?.id, streamer, application)}</Text>
      {field}
      {channel && <div className="inviteForever">
        <Checkbox checked={never} onChange={(enabled) => {
          const next = { ...options, max_age: enabled ? 0 : defaults.max_age || week };
          setOptions(next);
          void generate(next);
        }}>{t("QKJru/")}</Checkbox>
        <Tooltip text={t("Yx4IiC")}><Clickable className="inviteSettingsButton" aria-label={t("Yx4IiC")} onClick={() => openSettings(true)}><SettingsIcon size="sm" color="var(--primary-400)" /></Clickable></Tooltip>
      </div>}
    </>}
  </Modal>;
}

function CurrentInvite(props: InviteFriendsProps) {
  const guild = useGuild(props.guild.id);
  const me = useCurrentUser();
  const [account] = useState(me?.id);
  if (!guild || me?.id !== account) return null;
  return <InviteFriends {...props} guild={guild} />;
}

export function ActivityInviteForm({ name, create, ...props }: InvitedApplication & Pick<InviteFriendsProps, "guild" | "onClose"> & { channel: Channel }) {
  return <CurrentInvite {...props} application={{ name, create }} />;
}

export function openInviteModal(guild: Guild, channel?: Channel, event?: { id: string }): void {
  const target = inviteDestination(guild, channel);
  const watched = useWatching.getState().streams.filter((stream) => stream.channelId === target?.id);
  const streamer = !event && watched.length === 1 ? watched[0].ownerId : undefined;
  openModal((close) => <CurrentInvite guild={guild} channel={target} eventId={event?.id} streamer={streamer} onClose={close} />);
}
