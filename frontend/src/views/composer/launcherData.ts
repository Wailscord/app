import { useEffect, useMemo, useState } from "react";
import type { DirectoryApplication } from "@/discord/appDirectory";
import type { AppAuthorization } from "@/discord/connections";
import { gameIsRestricted } from "@/discord/games";
import { t } from "@/i18n";
import { fetchAuthorizations } from "@/stores/actions/connections";
import { timestampFromId } from "@/utils/snowflake";
import { frecencyScore, type FrecencyEntry } from "@/utils/frecency";
import { usePickerSettings } from "@/views/expression/pickerSettings";
import { builtinCommands } from "./autocomplete/builtins";
import type { SlashCommand } from "./autocomplete/commands";
import { commandSearchRank } from "./autocomplete/suggestedCommands";
import { installedGroups, useInstalledIndexes, type AppGroup } from "./launcherCommands";
import { launcherTestMode } from "@/stores/launcherCatalog";
import { useDeveloperShelf } from "@/stores/developerShelf";
import { useApplicationTestMode } from "@/stores/testMode";

export const builtinId = "-1";
interface Usage { score: number; latest: number }
type Scores = Map<string, Usage>;

export function usageScores(entries: Record<string, FrecencyEntry> | undefined, now: number, commands = false) {
  const result: Scores = new Map();
  if (entries) for (const [id, entry] of Object.entries(entries)) {
    if (!entry.recentUses?.length) continue;
    const score = frecencyScore(entry, now) / (commands ? 100 : 1);
    result.set(id, { score, latest: Number(entry.recentUses.at(-1)) });
  }
  return result;
}

export function commandScore(usage: Scores, command: SlashCommand) {
  const { id, guild_id } = command.root;
  return usage.get(guild_id ? `${id}:${guild_id}` : id)?.score ?? 0;
}

export function recentApps(groups: Map<string, AppGroup>, grants: AppAuthorization[], usage: Scores, now: number) {
  const apps = new Map<string, DirectoryApplication>();
  const rank = new Map(usage);
  for (const [id, group] of groups) if (id !== builtinId && (group.primary || group.commands.length)) apps.set(id, group.app);
  let newest: string | undefined, time = -1;
  for (const [id] of apps) {
    const latest = usage.get(id)?.latest ?? -1;
    if (latest > time) { newest = id; time = latest; }
  }
  for (const grant of grants) {
    const app = grant.application;
    if (!grant.scopes.includes("applications.commands") || groups.has(app.id) && !apps.has(app.id)) continue;
    const latest = timestampFromId(grant.id);
    if (latest > time) { newest = app.id; time = latest; }
    if (!apps.has(app.id)) apps.set(app.id, app);
    if (!groups.has(app.id) && !usage.has(app.id) && latest > (rank.get(app.id)?.latest ?? -1)) {
      rank.set(app.id, { score: frecencyScore({ totalUses: 1, recentUses: [String(latest)] }, now), latest });
    }
  }
  const sorted = [...apps.values()].sort((a, b) => (rank.get(b.id)?.score ?? 0) - (rank.get(a.id)?.score ?? 0) || a.name.localeCompare(b.name));
  const server = sorted.filter((app) => groups.get(app.id)?.context);
  if (newest && sorted[0]?.id !== newest) sorted.unshift(...sorted.splice(sorted.findIndex((app) => app.id === newest), 1));
  return { recent: sorted, server };
}

export function useLauncherData(channelId: string, home: boolean) {
  const { access, revision, indexes, loading, error } = useInstalledIndexes(channelId);
  const authorizationGeneration = useApplicationTestMode((s) => s.authorizationGeneration);
  const testMode = useMemo(launcherTestMode, [authorizationGeneration]);
  const [grants, setGrants] = useState<{ revision: number; rows: AppAuthorization[] }>();
  const prefs = usePickerSettings();
  const appScores = useMemo(() => usageScores(prefs.applicationFrecency?.applications, Date.now()), [prefs.applicationFrecency]);
  const commandScores = useMemo(() => usageScores(prefs.applicationCommandFrecency?.applicationCommands, Date.now(), true), [prefs.applicationCommandFrecency]);
  const ready = access != null;
  const { shelf: developers, failed: developerError } = useDeveloperShelf(home && ready);
  useEffect(() => {
    if (!ready || !home) return;
    let mounted = true;
    void fetchAuthorizations().then((rows) => { if (mounted) setGrants({ revision, rows }); }, () => { });
    return () => { mounted = false; };
  }, [ready, home, revision]);
  const groups = useMemo(() => {
    if (!access) return new Map<string, AppGroup>();
    const groups = indexes ? installedGroups(indexes, access) : new Map<string, AppGroup>();
    const app = { id: builtinId, name: t("UB2gG2"), description: t("X9fusn") };
    groups.set(app.id, { app, context: false, user: false, commands: builtinCommands(access.channel, "") });
    return groups;
  }, [indexes, access]);
  const lists = useMemo(() => recentApps(groups, grants?.revision === revision ? grants.rows : [], appScores, Date.now()), [groups, grants, revision, appScores]);
  return { ...lists, groups, appScores, commandScores, access, testMode, developers, developerError, revision, error, loading };
}

export type LauncherData = ReturnType<typeof useLauncherData>;

function matchApp(app: DirectoryApplication, query: string) {
  const name = app.name.toLocaleLowerCase();
  if (name.startsWith(query)) return 0;
  if (name.includes(query)) return 1;
  const description = app.description?.toLocaleLowerCase();
  if (description?.startsWith(query)) return 2;
  return description?.includes(query) ? 3 : -1;
}

export function launcherSearch(data: Pick<LauncherData, "access" | "groups" | "testMode" | "commandScores" | "appScores"> & Partial<Pick<LauncherData, "developers">>,
  text: string, activities: DirectoryApplication[], remote: DirectoryApplication[]) {
  const query = text.toLocaleLowerCase();
  const apps: { app: DirectoryApplication; bucket: number; score: number }[] = [];
  const commands: { app: DirectoryApplication; command: SlashCommand; bucket: number; score: number }[] = [];
  const seen = new Set<string>();
  function local(app: DirectoryApplication) {
    const bucket = matchApp(app, query);
    if (bucket < 0 || gameIsRestricted(app, data.access?.nsfwAllowed)) return;
    seen.add(app.id);
    apps.push({ app, bucket, score: data.appScores.get(app.id)?.score ?? 0 });
  }
  for (const group of data.groups.values()) {
    if (!group.primary && !group.commands.length) continue;
    if (!data.developers?.has(group.app.id) && (group.app.id !== data.testMode?.app.id || !data.testMode.activity)) local(group.app);
    for (const command of group.commands) {
      const bucket = commandSearchRank(command, query);
      if (bucket >= 0) commands.push({ app: group.app, command, bucket, score: commandScore(data.commandScores, command) });
    }
  }
  for (const app of activities) if (!seen.has(app.id)) local(app);
  commands.sort((a, b) => a.bucket - b.bucket || b.score - a.score || a.command.displayName.localeCompare(b.command.displayName));
  apps.sort((a, b) => a.bucket - b.bucket || b.score - a.score || a.app.name.localeCompare(b.app.name));
  const results = apps.map((item) => item.app);
  for (const app of remote) {
    if (seen.has(app.id) || data.developers?.has(app.id) || data.testMode?.activity && app.id === data.testMode.app.id) continue;
    seen.add(app.id);
    results.push(app);
  }
  return { commands, apps: results };
}
