import { useRef, useState, useSyncExternalStore } from "react";
import { Button, Heading, Popout, Spinner, Tag, Text, Tooltip } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import type { Channel, Guild, Member, Message, Role } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { BoostGemIcon, CheckmarkLargeIcon, ClockWarningIcon, LinkIcon, NewUserIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { getChannel, useCurrentUser, useGuild, useMember, useSortedRoles, useUser } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { roleColor } from "@/utils/colors";
import { Permissions } from "@/utils/permissions";
import { roleIconSource } from "@/utils/roleIcon";
import { timestampFromId } from "@/utils/snowflake";
import { insertComposerText } from "@/views/composer";
import { canModerateMember } from "@/views/composer/autocomplete/moderationCommands";
import { hasProviderMark, ProviderMark } from "@/views/connections/ProviderMark";
import { openLinkedRoles } from "@/views/guilds/LinkedRoles";
import { checkEligibility, requirementName, requirementText, type Eligibility } from "@/views/guilds/linkedRoleRequirements";
import { openUserProfileModal } from "@/views/profile";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import "./headerBadges.css";

const WEEK = 7 * 86_400_000;
const DID_REJOIN = 1;
const HIDDEN = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES;

export function isNewMember(guild: Pick<Guild, "id">, member: Pick<Member, "joined_at" | "flags"> | undefined, bot: boolean, now = Date.now()) {
  if (bot || !member?.joined_at || ((member.flags ?? 0) & DID_REJOIN) !== 0) return false;
  const joined = Date.parse(member.joined_at);
  return joined <= now && now - joined <= WEEK && now - timestampFromId(guild.id) >= WEEK;
}

export function NewMemberBadge({ message, channel, guildId }: { message: Message; channel: Channel; guildId: string }) {
  const guild = useGuild(guildId);
  const user = useUser(message.author.id) ?? message.author;
  const member = useMember(guildId, user.id);
  if (!guild || message.webhook_id != null || !isNewMember(guild, member, user.bot === true)) return null;
  const mention = () => insertComposerText({ channelId: channel.id, plainText: `@${user.username}`, rawText: `<@${user.id}>` });
  return <Popout position="right" align="center" renderPopout={({ closePopout }) => <div className="headerBadgePopout" role="dialog" aria-label={t("v/OYd2")}>
    <div className="headerBadgeInfo">
      <NewUserIcon size="custom" width={40} height={40} color="var(--text-feedback-positive)" />
      <div>
        <Heading variant="heading-sm/semibold">{t("v/OYd2")}</Heading>
        <Text variant="body-sm/normal">{t("Z85MlD")}</Text>
      </div>
    </div>
    <Button size="small" fullWidth autoFocus onClick={() => { closePopout(); mention(); }}>{t("+xsVS6", { username: user.username })}</Button>
  </div>}>
    <button type="button" className="newMemberBadge" aria-label={t("v/OYd2")}>
      <Tooltip text={t("v/OYd2")} labelChild={false}><span><NewUserIcon size="custom" width={20} height={20} /></span></Tooltip>
    </button>
  </Popout>;
}

export function RoleIconBadge({ role, guildId }: { role: Role; guildId?: string | null }) {
  const icon = <img className="roleIcon" src={roleIconSource(role, 20)} alt={t("9+YWrE", { name: role.name })} />;
  if (!guildId) return <Tooltip text={role.name}>{icon}</Tooltip>;
  const subscription = role.tags?.subscription_listing_id != null;
  return <Popout position="right" align="center" renderPopout={({ closePopout }) => <div className="headerBadgePopout" role="dialog" aria-label={role.name}>
    <div className="headerBadgeInfo">
      <img src={roleIconSource(role, 40)} alt="" width={40} height={40} />
      <div>
        <Heading variant="heading-sm/semibold">{role.name}</Heading>
        <Text variant="body-sm/normal">{t(subscription ? "t0928V" : "UDDkGy", { name: role.name })}</Text>
      </div>
    </div>
    <Button size="small" variant="secondary" fullWidth autoFocus icon={BoostGemIcon} onClick={() => {
      closePopout();
      navigate(channelPath(guildId, subscription ? "role-subscriptions" : "boosts"));
    }}>{t("H930+H")}</Button>
  </div>}>
    <button type="button" className="roleIconBadge"><Tooltip text={role.name} labelChild={false}>{icon}</Tooltip></button>
  </Popout>;
}

export function useVisibleTimeout(guildId: string | null | undefined, userId: string) {
  const until = Date.parse(useMember(guildId, userId)?.communication_disabled_until ?? "") || 0;
  const manager = useAccess(() => guildId != null && until > Date.now() && canModerateMember(guildId, "timeout", userId));
  useDeadline(until > Date.now() ? until : Infinity);
  return manager && until > Date.now();
}

export function TimedOutBadge() {
  return <Tooltip text={t("AeYyL+")} labelChild={false}><span className="communicationDisabled" role="img" aria-label={t("AmHag5")}>
    <ClockWarningIcon size="xxs" />
  </span></Tooltip>;
}

export function visibleLinkedRole(channel: Channel, roles: readonly Role[], member: Pick<Member, "roles"> | undefined) {
  const allowed = new Set<string>();
  for (const { id, type, deny } of channel.permission_overwrites ?? []) {
    if (Number(type) === 0 && (BigInt(deny ?? 0) & HIDDEN) === 0n) allowed.add(id);
  }
  return roles.find((role) => role.tags?.guild_connections === null && allowed.has(role.id) && member?.roles.includes(role.id));
}

export function LinkedRoleBadge({ message, channel, guildId }: { message: Message; channel: Channel; guildId: string }) {
  const roles = useSortedRoles(guildId);
  const member = useMember(guildId, message.author.id);
  const role = visibleLinkedRole(channel.parent_id && channel.thread_metadata ? getChannel(channel.parent_id) ?? channel : channel, roles, member);
  const [groups, setGroups] = useState<Eligibility>();
  const request = useRef<string>(undefined);
  if (!role) return null;
  const load = () => {
    if (request.current === role.id) return;
    request.current = role.id;
    setGroups(undefined);
    checkEligibility(guildId, role.id).then((value) => { if (request.current === role.id) setGroups(value); }, (error: unknown) => {
      request.current = undefined;
      showToast(error instanceof Error ? error.message : String(error), { kind: "error" });
    });
  };
  const color = roleColor(role)?.color;
  return <Popout align="top" position="right" onRequestOpen={load} renderPopout={({ closePopout }) =>
    <LinkedRolePopout {...{ role, guildId, groups }} userId={message.author.id} close={closePopout} />}>
    <button type="button" className="linkedRoleBadge" aria-label={`${role.name}, ${t("Wpsnar")}`}>
      <Tooltip text={t("Wpsnar")} labelChild={false}><span className="linkedRoleBadgeContent">
        <span className="linkedRoleBadgeIcon" style={color ? { background: color } : undefined}><LinkIcon size="custom" width={12} height={12} /></span>
        <Text tag="span" variant="body-xs/semibold" color="text-strong" className="linkedRoleBadgeName">{role.name}</Text>
      </span></Tooltip>
    </button>
  </Popout>;
}

function LinkedRolePopout({ role, guildId, groups, userId, close }: { role: Role; guildId: string; groups?: Eligibility; userId: string; close(): void }) {
  const member = useMember(guildId, useCurrentUser()?.id);
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
  if (!groups) return <div className="linkedRolePopout"><Spinner /></div>;
  const rules = new Map<string, Eligibility[number]>();
  for (const rule of groups.flat()) {
    const key = `${rule.connection_type}:${rule.application_id ?? ""}`;
    rules.set(key, [...rules.get(key) ?? [], rule]);
  }
  return <div className="linkedRolePopout" role="dialog" aria-label={role.name}>
    <Text className="linkedRolePopoutHeader" variant="body-xs/normal">
      {groups.length > 1 ? tx("D7uftB") : groups[0].length === 1 ? t("jDym4E") : tx("0eBj3x")}
    </Text>
    <div className="linkedRoleChecks">{[...rules].map(([key, group]) => {
      const [first] = group;
      const bot = first.application?.bot;
      return <div key={key}>
        <div className="linkedRoleProvider">
          {hasProviderMark(first.connection_type) && <ProviderMark provider={first.connection_type} size={20} light={light} />}
          <Text variant="body-sm/medium" color="interactive-text-active">{requirementName(first)}</Text>
          {bot && <Tag type="BOT" verified={((bot.public_flags ?? 0) & 65536) !== 0} />}
        </div>
        {group.map((rule, index) => rule.operator != null && <div key={index} className="linkedRoleCheck">
          <CheckmarkLargeIcon size="custom" width={18} height={18} color="var(--text-feedback-positive)" />
          <Text variant="body-xs/medium" color="text-strong">{requirementText(rule)}</Text>
        </div>)}
      </div>;
    })}</div>
    <div className="linkedRoleActions">
      {!member?.roles.includes(role.id) && <Button fullWidth onClick={() => { close(); openLinkedRoles(guildId, role.id); }}>{t("T1t1WV")}</Button>}
      <Button fullWidth variant="secondary" onClick={() => { close(); openUserProfileModal(userId, guildId); }}>{t("hgKDnG")}</Button>
    </div>
  </div>;
}
