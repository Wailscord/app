import { useMemo, useState, type CSSProperties } from "react";
import { OverflowCount, Avatar, Button, Heading, Text, Tooltip, cx } from "@/components/common";
import { ChannelType, type Channel, type Role, type User } from "@/discord/types";
import { AppsLockIcon, ChatIcon, GroupIcon, LinkIcon, PencilIcon, TextLockIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { Markdown, parseTopic } from "@/markdown";
import { computePermissions, getGuild, getMember, getSortedRoles, getUser, useCan, useChannelStore, useGuildStore, useMemberStore } from "@/stores";
import { addPermissionTarget, type OverwriteReview, type PermissionChannel } from "@/stores/actions/overwrites";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { channelAccessMask } from "@/stores/actions/serverOnboardingPromptsChannels";
import { useUserStore } from "@/stores/user";
import { displayAvatarURL, displayName, intToHex, Permissions } from "@/utils";
import { hasPermission, parsePermissions } from "@/utils/permissions";
import { ChannelActionModal } from "@/views/guilds";
import { TargetPicker, type AddTargets } from "@/views/guilds/ChannelPermissionTargets";
import { openModal } from "@/views/menus/shared";
import { openGuildSettings } from "@/views/guilds/settings";

export function isLockedChannel(channel: Channel) {
  const everyone = channel.permission_overwrites?.find((entry) => entry.id === channel.guild_id);
  return !!everyone && hasPermission(parsePermissions(everyone.deny), channelAccessMask(channel));
}

export function channelAudience(channel: Channel): { roles: Role[]; users: User[] } {
  const guild = getGuild(channel.guild_id);
  if (!guild) return { roles: [], users: [] };
  const overwrites = channel.permission_overwrites ?? [];
  const allowed = new Set(overwrites.filter((entry) => hasPermission(parsePermissions(entry.allow), Permissions.VIEW_CHANNEL)).map(({ id }) => id));
  const roles = getSortedRoles(guild.id).filter((role) => role.id !== guild.id &&
    (hasPermission(parsePermissions(role.permissions), Permissions.ADMINISTRATOR) || allowed.has(role.id)));
  const ids = new Set([guild.owner_id, ...overwrites.filter(({ type }) => type === 1).map(({ id }) => id)]);
  const users = [...ids].flatMap((id) => {
    const user = id ? getUser(id) : undefined;
    return user && (id === guild.owner_id || allowed.has(user.id) || hasPermission(computePermissions(guild, user.id), Permissions.ADMINISTRATOR)) ? [user] : [];
  });
  return { roles, users };
}

function AddTargetsModal({ channel, close }: { channel: PermissionChannel; close(): void }) {
  const [review] = useState<OverwriteReview>(() => ({ session: privatePanelSession(() => true), sourceId: channel.id, channel }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const guild = getGuild(channel.guild_id);
  const entries = useMemo(() => new Map(channel.permission_overwrites?.map((entry) => [entry.id, entry])), [channel]);
  if (!guild) return null;
  const add: AddTargets = (mode, targets, added) => {
    setBusy(true);
    setError("");
    void (async () => {
      try {
        for (const target of targets) {
          await addPermissionTarget(review, target, mode);
          added?.(target.id);
        }
        close();
      } catch (failure) {
        if (!(failure instanceof DOMException && failure.name === "AbortError")) setError(failure instanceof Error ? failure.message : String(failure));
      } finally { setBusy(false); }
    })();
  };
  return <TargetPicker guild={guild} channel={channel} entries={entries} pending={new Map()} busy={busy} remove={() => {}} mode="access"
    add={add} close={close} error={error} />;
}

function RoleRow({ role, guildId, last }: { role: Role; guildId: string; last: boolean }) {
  const settings = useCan(Permissions.MANAGE_ROLES, getGuild(guildId));
  const linked = role.tags?.guild_connections !== undefined;
  const style = { "--role": intToHex(role.color) ?? "var(--role-default)" } as CSSProperties;
  const content = <><span className={cx("channelAudienceDot", linked && "linked")}>{linked && <LinkIcon size="custom" width={9} height={9} color="var(--white)" />}</span>{role.name}</>;
  const className = cx("channelAudienceRole", last && "last");
  return settings ? <button type="button" style={style} className={cx(className, "wc-focus-ring")} onClick={() => openGuildSettings(guildId, "members")}>{content}</button>
    : <span style={style} className={className}>{content}</span>;
}

function People({ users, guildId, only }: { users: User[]; guildId: string; only: boolean }) {
  const name = (user: User) => displayName(user, getMember(guildId, user.id));
  const face = (user: User) => <Avatar size={24} src={displayAvatarURL(user, getMember(guildId, user.id), guildId, false, 48)} aria-label={name(user)} />;
  if (only) return <div className="channelAudienceUsers">
    {face(users[0])}<Text tag="span" variant="body-md/normal" className="channelAudienceName">{name(users[0])}</Text>&nbsp;
    <Text tag="span" variant="body-md/normal" color="text-muted">{t("rt0ERW")}</Text>
  </div>;
  return <div className="channelAudienceUsers">
    {users.slice(0, 5).map((user) => <Tooltip key={user.id} text={name(user)}><span>{face(user)}</span></Tooltip>)}
    {users.length > 5 && <Text tag="span" variant="body-xs/medium" className="channelAudienceMore"><OverflowCount count={users.length - 5} /></Text>}
  </div>;
}

export function PrivateChannelWelcome({ channel, name }: { channel: PermissionChannel; name: string }) {
  const nodes = useMemo(() => parseTopic(channel.topic ?? ""), [channel.topic]);
  const session = useUserStore((s) => s.authSession);
  const versions = [useChannelStore((s) => s.v), useGuildStore((s) => s.v), useMemberStore((s) => s.v), useUserStore((s) => s.v)];
  const { roles, users } = useMemo(() => channelAudience(channel), [channel, session, ...versions]);
  const manageChannel = useCan(Permissions.MANAGE_CHANNELS, channel), manageRoles = useCan(Permissions.MANAGE_ROLES, channel);
  const Icon = channel.type === ChannelType.GUILD_APP ? AppsLockIcon :
    channel.type === ChannelType.GUILD_VOICE || channel.type === ChannelType.GUILD_STAGE_VOICE ? ChatIcon : TextLockIcon;
  return <div className="channelWelcome container" id={`chat-messages-${channel.id}-${channel.id}`}>
    <div className="emptyChannelIcon"><Icon size="custom" width={42} height={42} color="var(--icon-strong)" /></div>
    <Heading level={3} className="header" variant="heading-xxl/semibold">{t("I3R7Vn", { channelName: name })}</Heading>
    <Text className="description">{tx("QuwqjG", { channelName: name, topicHook: (_children, key) =>
      <Markdown key={key} nodes={nodes} channelId={channel.id} guildId={channel.guild_id} /> })}</Text>
    {(manageChannel || manageRoles) && <div className="welcomeButtons channelButtons">
      <Button size="small" variant="secondary" icon={GroupIcon} onClick={() => openModal((close) => <AddTargetsModal channel={channel} close={close} />)}>{t("dMJ3Y6")}</Button>
      <Button size="small" variant="secondary" icon={PencilIcon} onClick={() => openModal((close) => <ChannelActionModal channel={channel} onClose={close} />)}>{t("3gUsJb")}</Button>
    </div>}
    <div className="channelAudience">
      {users.length > 0 && <People users={users} guildId={channel.guild_id} only={users.length === 1 && !roles.length} />}
      {roles.map((role, index) => <RoleRow key={role.id} role={role} guildId={channel.guild_id} last={index === roles.length - 1} />)}
    </div>
  </div>;
}
