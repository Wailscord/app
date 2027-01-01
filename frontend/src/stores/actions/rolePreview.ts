import { channelPath, getPath, getRoute, navigate, routeGuildId } from "@/router";
import { deleteChannel, getChannel, putChannel } from "../channel";
import { getGuild } from "../guild";
import { canViewCommunity } from "../guildPages";
import { canViewGuildContent, channelBarrier } from "../channelAccess";
import { afterBatch, touch } from "../core";
import { on } from "../dispatcher";
import { useLurkingStore } from "../lurking";
import { canKeepShopPreview, previewableRoles } from "../permission";
import { getRolePreview, useRolePreviewStore, type RolePreview } from "../rolePreview";
import { getCurrentUserId, useUserStore } from "../user";

function available(guildId: string) {
  return !!useUserStore.getState().authSession && useLurkingStore.getState().connected && canViewGuildContent(guildId);
}

function selectVisibleChannel(guildId: string, entering = false) {
  const route = getRoute();
  if (route.name !== "channel" || route.guildId !== guildId) {
    if (entering) navigate(channelPath(guildId));
    else if (routeGuildId(route) === guildId) navigate(getPath(), { replace: true });
    return;
  }
  const visible = (id: string | null) => {
    const channel = getChannel(id);
    return channel && channelBarrier(channel, guildId) !== "denied";
  };
  if (!visible(route.channelId)) navigate(channelPath(guildId), { replace: true });
  else if (route.threadId && !visible(route.threadId)) navigate(channelPath(guildId, route.channelId), { replace: true });
}

export function stopRolePreview(guildId: string) {
  const previews = useRolePreviewStore.getState().byGuild;
  const active = previews.get(guildId);
  if (!active) return;
  const route = getRoute();
  if (active.shop && (route.name === "server-shop" || route.name === "role-subscriptions") && route.guildId === guildId) {
    navigate(channelPath(guildId), { replace: true });
  }
  previews.delete(guildId);
  for (const { id } of active.shop?.channels ?? []) deleteChannel(id);
  touch(useRolePreviewStore);
  if (route.name === "community" && route.guildId === guildId && !canViewCommunity(guildId, route.page)) {
    navigate(channelPath(guildId), { replace: true });
  } else if (route.name === "channel" && route.guildId === guildId && !route.channelId) selectVisibleChannel(guildId);
}

export function startRolePreview(guildId: string, roleId: string, section?: "integrations") {
  const userId = getCurrentUserId();
  if (!userId || !available(guildId) || !previewableRoles(guildId).some((role) => role.id === roleId)) return false;
  useRolePreviewStore.getState().byGuild.set(guildId, { userId, roleIds: roleId === guildId ? [] : [roleId], section });
  touch(useRolePreviewStore);
  selectVisibleChannel(guildId, true);
  return true;
}

export function previewShop(guildId: string, shop: NonNullable<RolePreview["shop"]>) {
  const userId = getCurrentUserId();
  if (!userId || !available(guildId) || !canKeepShopPreview(guildId) || getRolePreview(guildId) || !previewableRoles(guildId).length) return false;
  useRolePreviewStore.getState().byGuild.set(guildId, { userId, roleIds: [], shop });
  for (const channel of shop.channels ?? []) putChannel(channel);
  touch(useRolePreviewStore);
  navigate(channelPath(guildId, shop.section === "subscriptions" ? "role-subscriptions" : "shop"));
  return true;
}

export function previewNewcomer(guildId: string, selected: ReadonlySet<string>, newcomer: NonNullable<RolePreview["newcomer"]>) {
  const userId = getCurrentUserId();
  if (!userId || !available(guildId) || !getGuild(guildId)?.features.includes("COMMUNITY") ||
    newcomer.guide && newcomer.guide.guild_id !== guildId) return false;
  const roles = previewableRoles(guildId);
  if (!roles.length) return false;
  const roleIds = roles.filter((role) => role.id !== guildId && selected.has(role.id)).map((r) => r.id);
  useRolePreviewStore.getState().byGuild.set(guildId, { userId, roleIds, newcomer });
  touch(useRolePreviewStore);
  if (newcomer.guide) navigate(channelPath(guildId, "@home"));
  else {
    let first: string | null = null;
    for (const id of newcomer.channelIds) {
      const channel = getChannel(id);
      if (channel?.guild_id === guildId && (channel.type === 0 || channel.type === 5) && !channelBarrier(channel, guildId)) { first = id; break; }
    }
    navigate(channelPath(guildId, first));
  }
  return true;
}

export function togglePreviewRole(guildId: string, roleId: string) {
  const active = getRolePreview(guildId);
  if (!active || active.userId !== getCurrentUserId() || roleId === guildId || !available(guildId) ||
    !previewableRoles(guildId).some((role) => role.id === roleId && (!active.shop || role.tags?.subscription_listing_id))) return;
  const ids = active.roleIds;
  const roleIds = ids.includes(roleId) ? ids.filter((id) => id !== roleId) : [...ids, roleId];
  useRolePreviewStore.getState().byGuild.set(guildId, { ...active, roleIds });
  touch(useRolePreviewStore);
  selectVisibleChannel(guildId);
}

function refreshChannel() {
  const route = getRoute();
  if (route.name === "channel" && route.guildId && getRolePreview(route.guildId)) selectVisibleChannel(route.guildId);
}
on(["CHANNEL_UPDATE", "THREAD_UPDATE", "THREAD_MEMBER_UPDATE", "THREAD_MEMBERS_UPDATE"], () => {
  if (useRolePreviewStore.getState().byGuild.size) afterBatch(refreshChannel);
});

function refresh() {
  for (const [guildId, active] of useRolePreviewStore.getState().byGuild) {
    const choices = previewableRoles(guildId);
    if (active.userId !== getCurrentUserId() || !available(guildId) || !choices.length ||
        active.newcomer && !getGuild(guildId)?.features.includes("COMMUNITY") || active.shop && !canKeepShopPreview(guildId)) {
      stopRolePreview(guildId);
      continue;
    }
    const allowed = new Set(choices.filter((role) => !active.shop || role.tags?.subscription_listing_id).map((role) => role.id));
    const roleIds = active.roleIds.filter((id) => allowed.has(id));
    if (roleIds.length !== active.roleIds.length) {
      useRolePreviewStore.getState().byGuild.set(guildId, { ...active, roleIds });
      touch(useRolePreviewStore);
    }
    selectVisibleChannel(guildId);
  }
}

on(["GUILD_ROLE_CREATE", "GUILD_ROLE_DELETE", "GUILD_ROLE_UPDATE", "GUILD_UPDATE", "GUILD_DELETE", "GUILD_CREATE",
  "CURRENT_MEMBER_CHANGE", "GUILD_MEMBER_REMOVE", "USER_UPDATE"], () => {
  if (useRolePreviewStore.getState().byGuild.size) afterBatch(refresh);
});
