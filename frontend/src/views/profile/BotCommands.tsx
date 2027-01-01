import { useId, useMemo } from "react";
import { Button, Text, Tooltip, type TabBarItem } from "@/components/common";
import { ApplicationFlag, applicationFlags } from "@/discord/applicationFlags";
import { gameIsRestricted } from "@/discord/games";
import { ChatIcon, GameControllerIcon, GroupIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { getApplication, useApplications } from "@/stores/applications";
import { getSelectedChannelId, useSelectedChannelId } from "@/stores/selected";
import { useCurrentUser } from "@/stores/user";
import { useAppLauncher } from "@/views/composer/appLauncher";
import type { SlashCommand } from "@/views/composer/autocomplete/commands";
import { openCommandLink } from "@/views/composer/CommandMention";
import { commandTarget, useCommandTargets } from "@/views/composer/commandTargets";
import { profileCommands, useInstalledIndexes } from "@/views/composer/launcherCommands";
import { EmptyTab } from "./activity/EmptyTab";
import { BodySection, type ProfileSurface } from "./BodySection";
import { botApplication } from "./BotActions";
import type { ProfileData } from "./useProfileData";

export function botTabs(commands: boolean, activity: boolean, mutualCount?: number): TabBarItem[] {
  const tabs: TabBarItem[] = [];
  if (commands) tabs.push({ id: "commands", label: t("0hKkS+") });
  if (activity) tabs.push({ id: "activity", label: t("chq59f") });
  const label = mutualCount == null ? t("4lTDZq") : mutualCount === 0 ? t("jpY0X5") : t("eE3oep", { count: mutualCount });
  tabs.push({ id: "servers", label }, { id: "data-access", label: t("WstFb0") });
  return tabs;
}

export function useBotCommandTarget(data: ProfileData) {
  const me = useCurrentUser();
  const app = botApplication(data);
  const ids = app?.popular_application_command_ids;
  const selected = useSelectedChannelId();
  const target = useCommandTargets((targets) => selected && ids?.length ? commandTarget(targets, selected) : undefined);
  const record = useApplications(() => app && target ? getApplication(app.id) : undefined);
  const user = data.user;
  if (!target || !me || !user || !app || !Array.isArray(ids) || gameIsRestricted(app, me.nsfw_allowed)) return;
  if (record && (gameIsRestricted(record, me.nsfw_allowed) || record.bot && record.bot.id !== user.id)) return;
  return { app, botId: user.id, target, ids };
}

type CommandContext = NonNullable<ReturnType<typeof useBotCommandTarget>>;

function CommandCard({ command, choose }: { command: SlashCommand; choose(command: SlashCommand): void }) {
  const description = useId();
  const label = `/${command.displayName}`;
  return <button type="button" className="up-commandCard wc-focus-ring" aria-label={label} aria-describedby={description} onClick={() => choose(command)}>
    <Text variant="body-md/semibold" color="text-strong">{label}</Text>
    <Text id={description} variant="body-sm/normal" color="text-subtle">{command.description}</Text>
  </button>;
}

export function BotCommandChips({ data, surface, onClose }: { data: ProfileData; surface: ProfileSurface; onClose?: () => void }) {
  const context = useBotCommandTarget(data);
  return context ? <BotCommands context={context} surface={surface} onClose={onClose} /> : null;
}

export function BotCommands({ context, full, surface, onClose }: { context: CommandContext; full?: boolean; surface?: ProfileSurface; onClose?: () => void }) {
  const { app, botId, ids, target } = context;
  const channelId = target.channel.id;
  const launch = useAppLauncher(channelId);
  const { access, indexes, loading } = useInstalledIndexes(channelId);
  const commands = useMemo(() => indexes && access ? profileCommands(indexes, access, app.id, botId, ids) : [],
    [indexes, access, app.id, botId, ids]);
  function choose(command: SlashCommand) {
    if (getSelectedChannelId() !== channelId || !command.available?.()) return;
    openCommandLink(target, command, "profile");
    onClose?.();
  }
  if (full && loading) return <div className="up-commandList" aria-busy="true">{ids.map((id) =>
    <div key={id} className="up-commandCard up-commandLoading" aria-hidden><span /><span /></div>)}</div>;
  if (!commands.length) return full ? <EmptyTab heading={t("YSNlV2")} /> : null;
  if (full) return <div className="up-commandList">
    {commands.map((command) => <CommandCard key={command.root.id} command={command} choose={choose} />)}
    {launch && <div className="up-allCommands"><Button variant="secondary" onClick={() => {
      if (getSelectedChannelId() !== channelId) return;
      launch(app);
      onClose?.();
    }}>{t("VEfKyb")}</Button></div>}
  </div>;
  return <BodySection title={t("0hKkS+")} surface={surface}>
    <ul className="up-commandChips">{commands.map((command) => <li key={command.root.id}>
      <Tooltip text={command.description} labelChild={false}>
        <Button size="small" variant="secondary" onClick={() => choose(command)}>/{command.displayName}</Button>
      </Tooltip>
    </li>)}</ul>
  </BodySection>;
}

const intents = [
  { mask: ApplicationFlag.MessageContent, icon: ChatIcon, title: "7Tmhfu", description: "eu5x7z" },
  { mask: ApplicationFlag.Presence, icon: GameControllerIcon, title: "awYSsM", description: "TpsXoC" },
  { mask: ApplicationFlag.GuildMembers, icon: GroupIcon, title: "WuKeSJ", description: "wOBmtV" },
] as const;

export function BotDataAccess({ data }: { data: Pick<ProfileData, "user" | "profile" | "bio"> }) {
  const app = botApplication(data);
  const flags = app ? applicationFlags(app) : 0n;
  return <div className="up-botData">
    {intents.map(({ mask, icon: Icon, title, description }) => (flags & mask) !== 0n && <div key={title} className="up-botDataRow">
      <div className="up-botDataIcon"><Icon size="custom" width={20} height={20} /></div>
      <div className="up-botDataText"><Text variant="heading-sm/semibold" color="text-strong">{t(title)}</Text>
        <Text variant="body-sm/normal">{t(description)}</Text></div>
    </div>)}
    <Text variant="body-xs/normal">{tx("b6nqk0", { helpCenterUrl: "https://support.discord.com/hc/articles/7933951485975" })}</Text>
  </div>;
}
