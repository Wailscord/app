import { useEffect, useMemo, useState } from "react";
import { Avatar, Button, Tag, Text, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ClockIcon, RobotIcon, TicketIcon, UserIcon } from "@/icons";
import { Markdown, parseBio } from "@/markdown";
import { canManageApp, removeGuildApp, type AppIntegration, type GuildIntegrations } from "@/stores/actions/guildIntegrations";
import { requestMembers } from "@/stores/actions/members";
import { useAccess } from "@/stores/channelAccess";
import { hasPremiumApp, loadGuildSubscriptions, useExpiredSubscriptions } from "@/stores/expiredSubscriptions";
import { useSortedRoles } from "@/stores/guild";
import { useMember } from "@/stores/member";
import { useCan } from "@/stores/permission";
import { displayAvatarURL } from "@/utils/cdn";
import { userTag } from "@/utils/names";
import { parsePermissions, Permissions } from "@/utils/permissions";
import { timestampFromId } from "@/utils/snowflake";
import { AppIcon } from "@/views/discoverApps/AppCard";
import { AppPermissionList } from "../AppPermissionList";
import { ConjureRemoval } from "../ConjureRemoval";
import { IntegrationCommands } from "./IntegrationCommands";
import { IntegrationConfirm } from "./IntegrationConfirm";
import { ApplicationWebhooks, type WebhooksState } from "./IntegrationWebhooks";

function GuildBot({ guild, row }: { guild: Guild; row: AppIntegration }) {
  const { application: app, scopes } = row;
  const bot = app.bot;
  const member = useMember(guild.id, bot?.id);
  const roles = useSortedRoles(guild.id);
  const installed = scopes?.includes("bot");
  useEffect(() => {
    if (installed && bot && !member) requestMembers(guild.id, [bot.id]);
  }, [guild.id, installed, bot, member]);
  if (!bot) return null;
  const assigned = roles.filter((role) => member?.roles.includes(role.id));
  const everyone = roles.find((role) => role.id === guild.id);
  const granted = assigned.reduce((bits, role) => bits | parsePermissions(role.permissions), parsePermissions(everyone?.permissions));
  return <section>
    <Text variant="heading-sm/semibold" className="integrationSubheading"><RobotIcon size="sm" />{t("AOdOYr")}</Text>
    {!installed ? <Text className="integrationEmpty" color="text-subtle">{t("pfLnza")}</Text> : <div className="integrationBot">
      <div className="integrationIdentity">
        <Avatar src={displayAvatarURL(bot, member, guild.id, false, 32)} size={32} />
        <Text variant="body-sm/normal">{userTag(bot)}</Text>
        <Tag type="BOT" verified={!!((bot.public_flags ?? 0) & 65536)} />
      </div>
      {member && everyone && assigned.length === member.roles.length && <>
        {assigned.length > 0 && <>
          <Text variant="body-sm/medium">{t("PCs0oo", { numRoles: assigned.length })}</Text>
          <div className="integrationRoles">{assigned.map((role) => <span key={role.id}>{role.name}</span>)}</div>
        </>}
        <AppPermissionList mask={granted} kind="bot" />
      </>}
    </div>}
  </section>;
}

interface AppProps { guild: Guild; row: AppIntegration; apps: GuildIntegrations["apps"]; hooks: WebhooksState; removed(): void }

export function IntegrationApp({ guild, row, apps, hooks, removed }: AppProps) {
  const [confirm, setConfirm] = useState(false);
  const { application: app, user } = row;
  const canRemove = useAccess(() => canManageApp(guild.id, app));
  const cancel = () => setConfirm(false);
  const canEdit = useCan(Permissions.MANAGE_ROLES, guild);
  const administrator = useCan(Permissions.ADMINISTRATOR, guild);
  useEffect(() => { if (administrator) void loadGuildSubscriptions(guild.id); }, [administrator, guild.id]);
  const premium = useExpiredSubscriptions(({ byGuild }) => hasPremiumApp(byGuild.get(guild.id), app.id));
  const description = useMemo(() => app.description && parseBio(app.description), [app.description]);
  return <>
    <div className="integrationIdentity">
      <AppIcon app={app} size={32} />
      <div><Text variant="heading-md/semibold" color="text-strong">{app.name}
        {premium && <Tooltip text={t("VFuFum")}><span className="integrationPremium" role="img" aria-label={t("VFuFum")}><TicketIcon size="xs" /></span></Tooltip>}</Text>
        <div className="integrationAdded"><ClockIcon size="xs" />{t("gcdJ8J", { timestamp: timestampFromId(row.id) })}
          {user && <><UserIcon size="xs" />{t("qE7oqs", { user: userTag(user) })}</>}
        </div>
      </div>
    </div>
    {description && <div className="markup integrationDescription"><Markdown nodes={description} /></div>}
    {canEdit && <IntegrationCommands guild={guild} applicationId={app.id} applicationName={app.name} hasCommandsScope={!!row.scopes?.includes("applications.commands")} />}
    <hr />
    <GuildBot guild={guild} row={row} />
    <ApplicationWebhooks state={hooks} applicationId={app.id} />
    <hr />
    <div className="integrationRemove">
      <Text variant="body-sm/normal">{t(canRemove ? "hdneL4" : "xRCMqx")}</Text>
      <Button variant="danger" disabled={!canRemove} onClick={() => setConfirm(true)}>{t("ebGf4m")}</Button>
    </div>
    {confirm && canRemove && <ConjureRemoval guildId={guild.id} source={{ kind: "integration", row, apps }} close={cancel} removed={removed}>
      <IntegrationConfirm title={t("rL9d/1", { applicationName: app.name })} action={t("ebGf4m")} error={`${t("wYqMmI")}: ${t("A4Mnst")}`} danger
        cancel={cancel} submit={(current) => removeGuildApp(guild.id, row, current)} success={removed}>
        {tx("FGE8ya", { applicationName: app.name })}
      </IntegrationConfirm>
    </ConjureRemoval>}
  </>;
}
