import { expect, test, vi } from "vitest";
import { Permissions } from "@/utils/permissions";
import { handleInputKey } from "../MessageInput";
import { installedGroups, launcherCommands } from "../launcherCommands";
import { suggestedCommands } from "./suggestedCommands";
import { findTrigger } from "./trigger";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const app = { id: "app", bot_id: "123", name: "Pingu", icon: null };
const root = { id: "1", type: 1, application_id: app.id, version: "1", name: "echo", description: "Repeat text" };
const index = {
  applications: [app, { ...app, id: "123", bot_id: "456" }],
  application_commands: [
    root,
    { ...root, id: "2", name: "echo-other", application_id: "123" },
    { ...root, id: "3", name: "echo-admin", default_member_permissions: "0" },
    { ...root, id: "4", name: "echo-elsewhere", guild_id: "other" },
    { ...root, id: "5", name: "echo-user", type: 2 },
    { ...root, id: "6", name: "echoes" },
  ],
};
const grants = Permissions.VIEW_CHANNEL | Permissions.USE_APPLICATION_COMMANDS | Permissions.SEND_MESSAGES;
const access = { channel: { id: "chat", type: 0, guild_id: "guild" } as const, userId: "me", roleIds: [], nsfwAllowed: false, grants };
const blank = { applications: [], application_commands: [] };
const groups = installedGroups({ context: index, user: blank, revision: 1 }, access);

test("app details isolate the selected app and rank only commands usable here", () => {
  const ranked = { ...index, application_commands: [
    ...index.application_commands, { ...root, id: "7", name: "tools", global_popularity_rank: 1,
      options: [{ type: 1, name: "show", description: "Show tools" }, { type: 1, name: "list", description: "List tools" }] },
  ] };
  const results = (order: string, mask: bigint = grants, id = app.id) => {
    const groups = installedGroups({ context: ranked, user: { applications: [], application_commands: [] }, revision: 1 }, {
      channel: { id: "channel", guild_id: "here", type: 0 }, roleIds: [], userId: "me", nsfwAllowed: false, grants: mask,
    });
    return launcherCommands(groups.get(id)?.commands ?? [], order).commands.map((row) => row.name);
  };
  expect(results("popular")).toEqual(["tools list", "tools show", "echo", "echoes"]);
  expect(results("name")).toEqual(["echo", "echoes", "tools list", "tools show"]);
  expect(results("popular", Permissions.VIEW_CHANNEL)).toEqual([]);
  expect(results("popular", undefined, "123")).toEqual(["echo-other"]);
});

test("mention suggestions replace through the caret and leave explicit autocomplete independent", () => {
  const text = "<@!123>  ec tail";
  const end = text.indexOf(" tail");
  expect(findTrigger(text, end, "suggestions")).toEqual({ type: "commands", botId: "123", query: "ec", start: 0, end });
  expect(findTrigger(text, end, "subcommands")).toBeNull();
  expect(findTrigger("/tools ch", 9, "subcommands")?.query).toBe("tools ch");
  for (const value of ["<@123> ", "<@&123> ec", "hello <@123> ec"]) expect(findTrigger(value, value.length, "suggestions")).toBeNull();
  expect(findTrigger("<@123> :sm", 10, "suggestions")?.type).toBe("emojis");
});

test("bot IDs, command type, guild and effective permissions constrain results before matching", () => {
  const commands = suggestedCommands(groups, "echo", "123");
  expect(commands.map((c) => c.name)).toEqual(["echo", "echoes"]);
  expect(suggestedCommands(groups, "echo", "456").map((c) => c.name)).toEqual(["echo-other"]);
  expect(suggestedCommands(groups, "echo", "unknown")).toEqual([]);
  const denied = installedGroups({ context: index, user: blank, revision: 1 }, { ...access, grants: Permissions.VIEW_CHANNEL });
  expect(suggestedCommands(denied, "echo", "123")).toEqual([]);
  expect(suggestedCommands(groups, "echo message:hi", "123").map((c) => c.name)).toEqual(["echo"]);
  expect(suggestedCommands(groups, "pingu", "123")).toEqual(commands);
});

test("bot suggestion prefixes accept either language and stop at argument boundaries", () => {
  const localized = { ...root, name_localized: "wiederholen", description_localized: "Text sagen", options: [
    { type: 3, name: "message", name_localized: "nachricht", description: "Text" },
  ] };
  const translated = installedGroups({ context: { ...index, application_commands: [localized] }, user: blank, revision: 1 }, access);
  for (const text of ["wi", "ec", "wiederholen nachricht:hi", "echo message:hi", "nachr", "sagen", "repeat"]) {
    expect(suggestedCommands(translated, text, "123").map((cmd) => cmd.displayName)).toEqual(["wiederholen"]);
  }
  expect(suggestedCommands(translated, "wi nachricht:hi", "123")).toEqual([]);
});

test("slash and bot queries both honor application overrides and personal installations, then limit ranked results", () => {
  const context = { applications: [{ ...app, permissions: { channels: { chat: false } } }], application_commands: [
    root, { ...root, id: "2", name: "echo-two", permissions: { channels: { chat: true } } },
  ] };
  const user = { applications: [{ ...app, bot_id: undefined, bot: { id: "123" } }], application_commands: [
    { ...root, id: "3", name: "echo-personal", integration_types: [1] },
  ] };
  const both = installedGroups({ context, user, revision: 1 }, access);
  for (const target of [undefined, "123"]) {
    expect(suggestedCommands(both, "echo", target).map((c) => c.name)).toEqual(["echo-personal", "echo-two"]);
  }
  const personal = installedGroups({ user, revision: 1 }, { ...access, grants: grants & ~Permissions.USE_APPLICATION_COMMANDS });
  expect(suggestedCommands(personal, "echo", "123").map((c) => c.name)).toEqual(["echo-personal"]);
  const many = { applications: [app], application_commands: Array.from({ length: 30 }, (_, i) => ({ ...root, id: String(i), name: `x-${i}`, description: "Echo something" })) };
  many.application_commands.push({ ...root, id: "31" });
  const rows = suggestedCommands(installedGroups({ context: many, user: blank, revision: 1 }, access), "echo");
  expect(rows).toHaveLength(20);
  expect(rows[0].name).toBe("echo");
});

test("Enter sends the mention until Tab or an arrow focuses a command", () => {
  const value = "<@123> ec";
  const rows = suggestedCommands(groups, "ec", "123").map((command) => ({ key: command.name, action: { kind: "command" as const, command }, content: null }));
  const ac = {
    open: true, trigger: findTrigger(value, value.length, "suggestions"), results: { title: null, rows },
    selected: undefined as number | undefined, setSelected(i: number) { this.selected = i; }, dismiss: vi.fn(),
  };
  const context = { ac, pick: vi.fn(), doSubmit: vi.fn(), value, caret: value.length };
  const press = (key: string) => handleInputKey({ key, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, preventDefault: vi.fn() }, context);
  press("Enter");
  expect(context.doSubmit).toHaveBeenCalledOnce();
  press("Tab");
  expect(context.pick).not.toHaveBeenCalled();
  expect(ac.selected).toBe(0);
  press("ArrowUp");
  press("Enter");
  expect(context.pick).toHaveBeenCalledWith(rows[1].action);
});
