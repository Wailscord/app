import { useEffect, useMemo, useRef, useState } from "react";
import { SearchBar, Spinner, type MenuEntry } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { t } from "@/i18n";
import { AppsIcon, SendMessageIcon } from "@/icons";
import { reopenThread } from "@/stores/actions/channels";
import { executeCommand } from "@/stores/actions/composer";
import { getChannel, useChannel } from "@/stores/channel";
import { applicationIconURL } from "@/utils/cdn";
import type { SlashCommand } from "@/views/composer/autocomplete/commands";
import { appSearchRank, commandSearchRank } from "@/views/composer/autocomplete/suggestedCommands";
import { CommandType, installedGroups, useInstalledIndexes, type AppGroup } from "@/views/composer/launcherCommands";
import { commandScore, usageScores } from "@/views/composer/launcherData";
import { recordAppCommand, usePickerSettings } from "@/views/expression/pickerSettings";
import { showActionError } from "./alert";
import "./appCommands.css";

interface Found { app: DirectoryApplication; command: SlashCommand }
type Scores = ReturnType<typeof usageScores>;
type Item = Extract<MenuEntry, { type: "item" }>;

export function frequentCommands(found: Found[], scores: Scores) {
  return found.filter(({ command }) => commandScore(scores, command) > 0)
    .sort((a, b) => commandScore(scores, b.command) - commandScore(scores, a.command)).slice(0, 5);
}

export function searchCommands(found: Found[], text: string, scores: Scores) {
  const query = text.toLocaleLowerCase();
  return found.flatMap((row) => {
    const ranks = [commandSearchRank(row.command, query), appSearchRank(row.app, query)].filter((rank) => rank >= 0);
    return ranks.length ? [{ row, rank: Math.min(...ranks) }] : [];
  }).sort((a, b) => a.rank - b.rank || commandScore(scores, b.row.command) - commandScore(scores, a.row.command) ||
    a.row.command.displayName.localeCompare(b.row.command.displayName)).map(({ row }) => row);
}

function SearchField({ query, focused, onChange }: { query: string; focused: boolean; onChange(query: string): void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focused) input.current?.focus({ preventScroll: true }); }, [focused]);
  return <SearchBar inputRef={input} query={query} onChange={onChange} onClear={() => onChange("")} placeholder={t("m1UwbP")} aria-label={t("m1UwbP")} />;
}

async function run(channel: Channel, { root, available }: SlashCommand, targetId: string) {
  if (!available?.()) return;
  try {
    await reopenThread(channel.id);
    await executeCommand(channel, root, [], { targetId }, available, available);
    recordAppCommand(root);
  } catch (error) { showActionError(error); }
}

function appLabel(app: DirectoryApplication, name: string) {
  return <span className="appCommandLabel">
    {app.icon ? <img src={applicationIconURL(app.id, app.icon, 40)} alt="" /> : <AppsIcon size="custom" width={20} height={20} color="currentColor" />}
    <span>{name}</span>
  </span>;
}

export function useAppCommands(type: typeof CommandType.USER | typeof CommandType.MESSAGE, targetId: string, channelId?: string | null, manage?: MenuEntry[]): Item | undefined {
  const channel = useChannel(channelId), parent = useChannel(channel?.parent_id);
  const supported = channel && channel.type !== ChannelType.GUILD_CATEGORY && parent?.type !== ChannelType.GUILD_MEDIA ? channel : undefined;
  const { access, indexes, loading } = useInstalledIndexes(supported?.id, true);
  const [query, setQuery] = useState("");
  const frecency = usePickerSettings().applicationCommandFrecency;
  const scores = useMemo(() => usageScores(frecency?.applicationCommands, Date.now(), true), [frecency]);
  const groups = useMemo<AppGroup[]>(() => indexes && access
    ? [...installedGroups(indexes, access, undefined, type).values()].filter((group) => group.commands.length)
      .sort((a, b) => a.app.name.localeCompare(b.app.name)) : [], [indexes, access, type]);
  const found = useMemo(() => groups.flatMap(({ app, commands }) => commands.map((command) => ({ app, command }))), [groups]);
  if (!supported) return;

  const row = ({ app, command }: Found, icon: boolean, prefix = ""): MenuEntry => ({
    type: "item", id: `${prefix}${command.root.id}`, label: icon ? appLabel(app, command.displayName) : command.displayName, icon: SendMessageIcon,
    action: () => { const target = getChannel(supported.id); if (target) void run(target, command, targetId); },
  });
  const search: MenuEntry = { type: "control", id: "command-search", control: ({ focused }) => <SearchField query={query} focused={focused} onChange={setQuery} /> };
  const empty: MenuEntry = { type: "item", id: "menu-commands-empty", label: t("YSNlV2"), disabled: true };
  let children: MenuEntry[];
  if (loading) children = [{ type: "item", id: "menu-commands-placeholder", label: <Spinner type="pulsingEllipsis" />, disabled: true }];
  else if (query) {
    const matches = searchCommands(found, query, scores);
    children = [search, { type: "separator" }, ...matches.length ? matches.map((match) => row(match, true)) : [empty]];
  } else if (!found.length) children = [empty];
  else {
    const frequent = frequentCommands(found, scores);
    children = [search,
      ...frequent.length ? [{ type: "group" as const, id: "frequent", label: t("V0w2ap"), items: frequent.map((match) => row(match, true, "frequent-")) }] : [],
      { type: "group", id: "applications", label: t("PHjkRE"), items: groups.map(({ app, commands }) => ({
        type: "item", id: app.id, label: appLabel(app, app.name), children: commands.map((command) => row({ app, command }, false)),
      })) }];
  }
  if (manage?.length) children.push({ type: "separator" }, ...manage);
  return { type: "item", id: "apps", label: t("PHjkRE"), children };
}
