import type { ComponentOption, SelectComponent } from "@/discord/interactionModal";
import type { Channel, User } from "@/discord/types";
import { Avatar } from "@/components/common";
import { FolderIcon, ShieldUserIcon, UserIcon } from "@/icons";
import { getChannel, getMember, getRole, getUser, useRole, useStatus, useUser } from "@/stores";
import { useRoleCounts } from "@/stores/actions/roleMembers";
import { searchGuildMembers } from "@/stores/actions/composer";
import { getSortedRoles } from "@/stores/guild";
import { displayAvatarURL, displayName, roleColor, userTag } from "@/utils";
import { fuzzy } from "@/utils/fuzzy";
import { roleIconSource } from "@/utils/roleIcon";
import { candidateUsers, matchUsers, queryChannels } from "@/views/composer/autocomplete/queries";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";

export interface SelectContext {
  guild_id?: string | null;
  channel_id: string;
  mentions?: User[];
}

export interface SelectChoice extends ComponentOption {
  kind?: "user" | "role" | "channel";
}

const LIMIT = 15;
const CATEGORY = 4;

const contextGuild = (context: SelectContext) => context.guild_id ?? getChannel(context.channel_id)?.guild_id ?? undefined;
const choosesUsers = (input: SelectComponent) => input.type === 5 || input.type === 7;
const choosesRoles = (input: SelectComponent) => input.type === 6 || input.type === 7;

function knownUser(id: string, channel: Channel | undefined, context: SelectContext) {
  return getUser(id) ?? channel?.recipients?.find((user) => user.id === id) ?? context.mentions?.find((user) => user.id === id);
}

function users(channel: Channel, context: SelectContext) {
  const found = new Map(candidateUsers(channel).map((user) => [user.id, user]));
  if (!channel.guild_id) for (const user of [...channel.recipients ?? [], ...context.mentions ?? []]) if (!found.has(user.id)) found.set(user.id, user);
  return found.values();
}

export function findChoices(input: SelectComponent, context: SelectContext, query: string): SelectChoice[] {
  if (input.type === 3) return input.options ?? [];
  const channel = getChannel(context.channel_id);
  if (!channel) return [];
  const guildId = contextGuild(context);
  const text = query.trim();
  if (input.type === 8) return queryChannels(channel, text, LIMIT, input.channel_types)
    .map((item) => ({ kind: "channel", value: item.id, label: item.name ?? item.id }));
  const choices: SelectChoice[] = [];
  if (choosesUsers(input)) {
    if (guildId && text) searchGuildMembers(guildId, text, LIMIT);
    for (const { user } of matchUsers(text, users(channel, context), guildId, LIMIT))
      choices.push({ kind: "user", value: user.id, label: displayName(user, getMember(guildId, user.id)) });
  }
  if (guildId && choosesRoles(input)) {
    for (const role of getSortedRoles(guildId)) {
      if (choices.length >= LIMIT) break;
      if (role.id !== guildId && fuzzy(text.toLowerCase(), role.name.toLowerCase())) choices.push({ kind: "role", value: role.id, label: role.name });
    }
  }
  return choices;
}

export function choiceFor(input: SelectComponent, context: SelectContext, value: string): SelectChoice {
  const option = input.options?.find((entry) => entry.value === value);
  if (option) return option;
  const guildId = contextGuild(context);
  const channel = input.type === 8 ? getChannel(value) : undefined;
  if (channel) return { kind: "channel", value, label: channel.name ?? value };
  const role = guildId && choosesRoles(input) ? getRole(guildId, value) : undefined;
  if (role) return { kind: "role", value, label: role.name };
  const user = choosesUsers(input) ? knownUser(value, getChannel(context.channel_id), context) : undefined;
  return { kind: user && "user", value, label: user ? displayName(user, getMember(guildId, value)) : value };
}

function UserPicture({ id, context, size }: { id: string; context: SelectContext; size: 16 | 24 }) {
  const guildId = contextGuild(context);
  const user = useUser(id) ?? knownUser(id, getChannel(context.channel_id), context);
  const status = useStatus(id);
  if (!user) return null;
  return <Avatar src={displayAvatarURL(user, getMember(guildId, id), guildId, false, size)} size={size} aria-hidden
    status={size === 16 ? undefined : status === "invisible" ? "offline" : status} />;
}

function RolePicture({ id, context, size }: { id: string; context: SelectContext; size: number }) {
  const guildId = contextGuild(context);
  const role = useRole(guildId, id);
  if (!role) return null;
  if (role.icon || role.unicode_emoji) return <img src={roleIconSource(role, size)} alt="" width={size} height={size} />;
  return <ShieldUserIcon size="custom" width={size} height={size} color={roleColor(role)?.color ?? "var(--text-muted)"} />;
}

export function ChoicePicture({ choice, context, size }: { choice: SelectChoice; context: SelectContext; size: 16 | 24 }) {
  if (choice.kind === "user") return <UserPicture id={choice.value} context={context} size={size} />;
  if (choice.kind === "role") return <RolePicture id={choice.value} context={context} size={size} />;
  const channel = choice.kind === "channel" ? getChannel(choice.value) : undefined;
  if (!channel) return null;
  const Icon = channel.type === CATEGORY ? FolderIcon : channelTypeIcon(channel);
  return <Icon size="custom" width={size} height={size} />;
}

function RoleCount({ id, guildId }: { id: string; guildId: string }) {
  const count = useRoleCounts(guildId)?.get(id);
  return count == null ? null : <span className="selectRoleCount"><UserIcon size="sm" />{count}</span>;
}

export function ChoiceDetail({ choice, context }: { choice: SelectChoice; context: SelectContext }) {
  const guildId = contextGuild(context);
  if (choice.kind === "role") return guildId ? <RoleCount id={choice.value} guildId={guildId} /> : null;
  const user = choice.kind === "user" ? knownUser(choice.value, getChannel(context.channel_id), context) : undefined;
  return user ? <span className="selectUserTag">{userTag(user)}</span> : null;
}
