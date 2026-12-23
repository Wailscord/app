import { useEffect, useMemo, useState } from "react";
import type { MenuEntry } from "@/components/common";
import type { User } from "@/discord/types";
import { t } from "@/i18n";
import { fetchGuildCommandIndex, fetchUserCommandIndex, useCommandRevision, type CommandIndex } from "@/stores/actions/composer";
import { canManageIntegrations } from "@/stores/actions/guildIntegrations";
import { hasApplicationGrant, useApplicationGrant } from "@/stores/applicationAuthorization";
import { canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { isJoinedGuild } from "@/stores/guild";
import { useUserStore } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { openGuildSettings } from "@/views/guilds/settings";
import { openSettings } from "@/views/settings/store";

interface Installation { app: { id: string }; context: boolean; user: boolean }

export function managementItems(installation: Installation | undefined, guildId: string | null | undefined, revision: number, selected?: () => void) {
  const items: MenuEntry[] = [];
  const owner = useUserStore.getState().authSession;
  if (!owner || !installation || !snowflake(installation.app.id)) return items;
  const applicationId = installation.app.id;
  const current = () => useUserStore.getState().authSession === owner && useCommandRevision.getState() === revision;
  if (!current()) return items;
  if (guildId && installation.context && canManageIntegrations(guildId)) {
    items.push({ type: "item", id: "manage-server-integration", label: t("IuSJT8"), action: () => {
      if (!current() || !canManageIntegrations(guildId)) return;
      openGuildSettings(guildId, { applicationId });
      selected?.();
    } });
  }
  if (installation.user && hasApplicationGrant(applicationId)) {
    items.push({ type: "item", id: "manage-authorized-app", label: t("V8ruvz"), action: () => {
      if (!current() || !hasApplicationGrant(applicationId)) return;
      openSettings("authorized-apps", { applicationId });
      selected?.();
    } });
  }
  return items;
}

export function useManagementItems(installation: Installation | undefined, guildId: string | null | undefined, revision: number, selected?: () => void) {
  useAccess(() => !!guildId && !!installation?.context && canManageIntegrations(guildId));
  useApplicationGrant(installation?.user ? installation.app.id : undefined);
  return managementItems(installation, guildId, revision, selected);
}

export function botInstallation(botId: string, guild?: CommandIndex, personal?: CommandIndex): Installation | undefined {
  const matches = (app: CommandIndex["applications"][number]) => (app.bot_id ?? app.bot?.id ?? app.id) === botId;
  const server = guild?.applications.find(matches);
  const user = personal?.applications.find(matches);
  const app = server ?? user;
  if (app) return { app, context: server != null, user: user?.id === app.id };
}

export function useBotManagementItems(user: User, guildId?: string | null) {
  const botId = user.bot && !user.system && user.discriminator !== "0000" ? user.id : undefined;
  const owner = useUserStore((s) => botId && s.authSession);
  const revision = useCommandRevision((n) => botId ? n : 0);
  const guild = useAccess(() => botId && guildId && isJoinedGuild(guildId) && canViewGuildContent(guildId) ? guildId : undefined);
  const scope = useMemo(() => botId && owner ? { botId, guild, owner, revision } : undefined, [botId, guild, owner, revision]);
  const [result, setResult] = useState<{ scope: typeof scope; app?: Installation }>();
  useEffect(() => {
    if (!scope) return;
    let mounted = true;
    void Promise.all([
      scope.guild ? fetchGuildCommandIndex(scope.guild).catch(() => undefined) : undefined,
      fetchUserCommandIndex().catch(() => undefined),
    ]).then(([server, personal]) => {
      if (mounted) setResult({ scope, app: botInstallation(scope.botId, server, personal) });
    });
    return () => { mounted = false; };
  }, [scope]);
  return useManagementItems(result?.scope === scope ? result?.app : undefined, guild, revision);
}
