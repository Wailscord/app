import { ChannelType, type Channel, type Member, type PermissionOverwrite, type Role } from "@/discord/types";
import { APP_REQUIRED, canEditTarget, canRemoveOverwrite, categoryOverwrites, channelPermissionGroups, emptyOverwrite, explicitManagement,
  grantOverwrite, MANAGE_PERMISSIONS, overwriteDifference, replaceOverwrite, sameOverwrite, sameOverwrites, supportsPermissionEditor,
  syncedWithCategory } from "@/stores/actions/overwritePolicy";
import { channelAccessMask } from "@/stores/actions/serverOnboardingPromptsChannels";
import { computeFromInputs } from "@/stores/permission";
import { hasPermission, Permissions as P } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { mockOfficialGuild, type GuildFixture } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import type { MockState } from "../state";
import { fail, isRecord, noContent, notFound, type Req, type Route } from "./core";

const denied = () => fail(403, 50013, "Missing Permissions");
const invalid = () => fail(400, 50035, "Invalid permission overwrite");
type Failure = { error: ReturnType<typeof fail> };
interface OverwriteContext {
  channel: Channel;
  fixture: GuildFixture;
  member: Member | undefined;
  roles: Map<string, Role>;
  entries: PermissionOverwrite[];
  inputs: Parameters<typeof computeFromInputs>[0];
  permissions: bigint;
  available: bigint;
}

function contextFor(channel: Channel, state: MockState): OverwriteContext | Failure {
  const fixture = state.guildOf.get(channel.id);
  if (!fixture || channel.guild_id !== fixture.id) return { error: notFound("Channel") };
  if (!supportsPermissionEditor(channel)) return { error: invalid() };
  const roles = new Map(fixture.roles.map((role) => [role.id, role]));
  const member = fixture.members.find((m) => m.user_id === ME.id);
  const entries = channel.permission_overwrites ?? [];
  const inputs = { guild: fixture.properties, member, roles, userId: ME.id, currentUserId: ME.id, currentUserMfa: !!ME.mfa_enabled,
    currentUserIsGuest: ((member?.flags ?? 0) & (1 << 4)) !== 0, overwrites: entries };
  const permissions = computeFromInputs(inputs);
  if (!hasPermission(permissions, MANAGE_PERMISSIONS) || ((channel.flags ?? 0) & (1 << 9)) !== 0) return { error: denied() };
  const { available } = channelPermissionGroups(channel, fixture.properties, { officialMessages: mockOfficialGuild(fixture) });
  return { channel, fixture, member, roles, entries, inputs, permissions, available };
}

function parseOverwrite(value: unknown): PermissionOverwrite | undefined {
  if (!isRecord(value)) return;
  const { id, type, allow, deny } = value;
  if (typeof id !== "string" || !/^\d+$/.test(id) || (type !== 0 && type !== 1) ||
    typeof allow !== "string" || typeof deny !== "string" || !/^\d+$/.test(allow) || !/^\d+$/.test(deny) ||
    (BigInt(allow) & BigInt(deny)) !== 0n) return;
  return { id, type, allow, deny };
}

function changeError(context: OverwriteContext, current: PermissionOverwrite | undefined, next: PermissionOverwrite | null, syncing = false) {
  const target = next ?? current;
  if (!target) return notFound("Overwrite");
  if (current && current.type !== target.type) return invalid();
  const member = context.fixture.members.find((m) => m.user_id === target.id);
  if (target.type === 0 ? !context.roles.has(target.id) : !member) return notFound(target.type === 0 ? "Role" : "Member");
  const { channel, permissions, entries } = context;
  const changed = overwriteDifference(current, next ?? undefined);
  if (channel.type === ChannelType.GUILD_APP && channel.application_id === target.id && (!next || (!syncing && (changed & APP_REQUIRED)))) return denied();
  const mask = channelAccessMask(channel);
  const retaining = !syncing && target.type === 1 && target.id === ME.id && next && hasPermission(permissions, mask) &&
    sameOverwrite(grantOverwrite(current ?? emptyOverwrite(ME.id, 1), mask), next);
  if (!retaining && !canEditTarget(context.fixture.properties, context.roles, ME.id, context.member, target, member)) return denied();
  if (!next) return canRemoveOverwrite(permissions, target) ? undefined : denied();
  if (!hasPermission(permissions & context.available, changed)) return denied();
  if (!syncing && (changed & P.MANAGE_ROLES) && !hasPermission(permissions, P.ADMINISTRATOR) &&
    !explicitManagement(context.fixture.id, entries, context.member, ME.id)) return denied();
}

export function validateChannelOverwriteReplacement(channel: Channel, state: MockState, value: unknown): { overwrites: PermissionOverwrite[] } | Failure {
  if (!Array.isArray(value)) return { error: invalid() };
  const context = contextFor(channel, state);
  if ("error" in context) return context;
  const previous = new Map(context.entries.map((entry) => [entry.id, entry]));
  const ids = new Set<string>();
  const overwrites: PermissionOverwrite[] = [];
  for (const raw of value) {
    const next = parseOverwrite(raw);
    if (!next || ids.has(next.id)) return { error: invalid() };
    ids.add(next.id);
    overwrites.push(next);
  }
  const parent = channel.parent_id && state.channels.get(channel.parent_id);
  const bot = channel.type === ChannelType.GUILD_APP ? channel.application_id : undefined;
  const syncing = !!parent && parent.type === ChannelType.GUILD_CATEGORY && parent.guild_id === channel.guild_id &&
    sameOverwrites(categoryOverwrites(parent, bot), overwrites);
  if (syncing) {
    const category = contextFor(parent, state);
    if ("error" in category) return category;
    context.available |= category.available;
  }
  for (const next of overwrites) {
    const current = previous.get(next.id);
    if (sameOverwrite(current, next)) continue;
    const error = changeError(context, current, next, syncing);
    if (error) return { error };
  }
  for (const current of context.entries) {
    if (ids.has(current.id)) continue;
    const error = changeError(context, current, null, syncing);
    if (error) return { error };
  }
  if (!hasPermission(computeFromInputs({ ...context.inputs, overwrites }), MANAGE_PERMISSIONS)) return { error: denied() };
  return { overwrites };
}

export function commitChannelOverwrites(channel: Channel, state: MockState, overwrites: PermissionOverwrite[]) {
  const previous = channel.permission_overwrites ?? [];
  channel.permission_overwrites = overwrites;
  dispatch("CHANNEL_UPDATE", channel);
  if (channel.type !== ChannelType.GUILD_CATEGORY) return;
  const fixture = state.guildOf.get(channel.id);
  const original = { ...channel, permission_overwrites: previous };
  for (const child of fixture?.channels ?? []) {
    if (child.parent_id !== channel.id || !state.channels.has(child.id)) continue;
    const bot = child.type === ChannelType.GUILD_APP ? child.application_id : undefined;
    if (!syncedWithCategory(child, original, bot)) continue;
    child.permission_overwrites = bot ? categoryOverwrites(channel, bot) : overwrites;
    dispatch("CHANNEL_UPDATE", child);
  }
}

function overwrite({ method, params: [channelId, id], body }: Req, state: MockState) {
  const channel = state.channels.get(channelId);
  if (!channel) return notFound("Channel");
  const context = contextFor(channel, state);
  if ("error" in context) return context.error;
  const current = context.entries.find((entry) => entry.id === id);
  const removing = method.toUpperCase() === "DELETE";
  const next = removing ? null : parseOverwrite({ ...body, id });
  if (!removing && !next) return invalid();
  const error = changeError(context, current, next ?? null);
  if (error) return error;
  const overwrites = replaceOverwrite(context.entries, id, next ?? null);
  const required = MANAGE_PERMISSIONS | (removing ? 0n : overwriteDifference(current, next ?? undefined));
  if (!hasPermission(computeFromInputs({ ...context.inputs, overwrites }), required)) return denied();
  commitChannelOverwrites(channel, state, overwrites);
  return noContent();
}

export const overwriteRoutes: Route[] = ["PUT", "DELETE"].map((method) => ({
  method, pattern: /^\/channels\/(\d+)\/permissions\/(\d+)$/, handler: overwrite,
}));
