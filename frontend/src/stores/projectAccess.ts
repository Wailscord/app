import { serverWidgetsEnabled, showConjureApps } from "./actions/guildIntegrations";
import { subscribeAgreements } from "./channelAccess";
import { afterBatch } from "./core";
import { useExperimentStore } from "./experiments";
import { canUseMemberPages } from "./guildPages";
import { getGuild, getGuilds, useGuildStore } from "./guild";
import { onboardingRequired, useOnboardingStore } from "./guildOnboarding";
import { useLurkingStore } from "./lurking";
import { getMember, useMemberStore } from "./member";
import { can } from "./permission";
import { useRolePreviewStore } from "./rolePreview";
import { useUserStore } from "./user";
import { Permissions } from "@/utils/permissions";
import { hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

function signedIn() {
  const user = useUserStore.getState(), gateway = useLurkingStore.getState();
  return !!user.currentUserId && !!user.authSession && gateway.connected && !!gateway.sessionId &&
    !hidePersonalInformation(useStreamerMode.getState());
}

function member(id: string) {
  return canUseMemberPages(id) && !!getMember(id, useUserStore.getState().currentUserId) && !onboardingRequired(id);
}

function eligible(id: string) {
  return showConjureApps(id) && member(id);
}

export function canUseServerWidget(id: string) {
  return signedIn() && serverWidgetsEnabled(id) && member(id);
}

export function canUseProjects(guildId?: string) {
  return signedIn() && (guildId != null ? eligible(guildId) : getGuilds().some(guild => eligible(guild.id)));
}

export function eligibleGuilds() {
  return signedIn() ? getGuilds().filter(guild => eligible(guild.id)).sort((a, b) => a.name.localeCompare(b.name)) : [];
}

export function canCreateProject(guildId?: string) {
  return canUseProjects(guildId) && (guildId == null || can(Permissions.MANAGE_CHANNELS | Permissions.MANAGE_GUILD, getGuild(guildId)));
}

export function observeProjectAccess(signature: () => string, reload: () => void, reset = reload) {
  let previous = signature();
  function reconcile() {
    const next = signature();
    if (previous !== next) {
      previous = next;
      reload();
    }
  }
  const sync = () => afterBatch(reconcile);
  const stops = [useRolePreviewStore, useGuildStore, useMemberStore, useExperimentStore, useOnboardingStore].map(store => store.subscribe(sync));
  stops.push(subscribeAgreements(sync), useStreamerMode.subscribe((next, prev) => {
    if (hidePersonalInformation(next) !== hidePersonalInformation(prev) || hideInstantInvites(next) !== hideInstantInvites(prev)) reload();
  }), useUserStore.subscribe((next, prev) => {
    if (next.authSession !== prev.authSession || next.currentUserId !== prev.currentUserId) reset();
    else if (next.currentUserId && next.users.get(next.currentUserId) !== prev.users.get(next.currentUserId)) sync();
  }), useLurkingStore.subscribe((next, prev) => {
    if (next.generation !== prev.generation || next.sessionId !== prev.sessionId || next.connected !== prev.connected) reset();
  }));
  return () => { for (const stop of stops) stop(); };
}
