import { afterEach, expect, test, vi } from "vitest";
import type { Hooks } from "@/extensions/api";
import { addHook } from "@/extensions/hooks";
import type { ApplicationCommand, CommandOption } from "@/stores/actions/composer";
import { commandLeaves, typedFields } from "./commands";
import { findTypedCommands, typedArgument } from "./typedCommands";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const option = (type: number, name: string, extra?: Partial<CommandOption>): CommandOption => ({ type, name, description: name, ...extra });
const command = (id: string, name: string, options: CommandOption[] = []): ApplicationCommand =>
  ({ id, version: "1", type: 1, application_id: `app${id}`, name, description: name, options });
const play = command("1", "play", [option(3, "query", { required: true }), option(11, "file"), option(5, "shuffle")]);
const role = command("2", "role", [option(1, "add", { options: [option(6, "user", { required: true })] }), option(1, "remove")]);
const find = (value: string, ...commands: ApplicationCommand[]) => findTypedCommands("5", value, commandLeaves(commands));

let remove = () => {};
const seen = vi.fn<Hooks["command.typed"]>((_command, { matches }) => matches.length === 1 ? matches[0] : undefined);
const choose = () => { remove = addHook("test", "command.typed", seen); };
afterEach(() => { remove(); seen.mockClear(); });

test("text after a command keeps the command and becomes its argument", () => {
  choose();
  const found = find("/Play https://example.com/a?b=c d e f", play, role);
  expect(found?.commands.map(({ name }) => name)).toEqual(["play"]);
  expect(found?.chosen?.root).toBe(play);
  expect(seen.mock.lastCall?.[1]).toEqual({ channelId: "5", argument: "https://example.com/a?b=c d e f", matches: [
    { id: "1", applicationId: "app1", name: "play", options: [
      { name: "query", type: 3, required: true }, { name: "file", type: 11, required: false }, { name: "shuffle", type: 5, required: false },
    ] },
  ] });
});

test("text that isn't a command stays text", () => {
  choose();
  for (const value of ["/pla foo", "/players foo", "/unknown foo", " /play foo", "play foo", "/ play"]) expect(find(value, play, role)).toBeUndefined();
  expect(seen).not.toHaveBeenCalled();
});

test("a group waits for its subcommand, and the longest name wins", () => {
  choose();
  const queue = command("3", "queue", [option(3, "text")]), list = command("4", "queue", [option(1, "list")]);
  expect(find("/role ", role)?.commands.map(({ name }) => name)).toEqual(["role add", "role remove"]);
  expect(seen).not.toHaveBeenCalled();
  expect(find("/role add <@1>", role)?.chosen?.name).toBe("role add");
  expect(find("/queue li", queue, list)?.chosen).toBeUndefined();
  expect(find("/queue song", queue, list)?.chosen?.root).toBe(queue);
  expect(find("/queue list", queue, list)?.chosen?.root).toBe(list);
});

test("the same name in several apps leaves the choice to the user", () => {
  choose();
  const other = command("9", "play", [option(3, "song")]);
  expect(find("/play foo", play, other)).toMatchObject({ commands: [{ root: play }, { root: other }], chosen: undefined });
});

test("an extension can only choose a command that matches", () => {
  remove = addHook("test", "command.typed", () => ({ id: "2", applicationId: "app2", name: "role add", options: [] }));
  expect(find("/play foo", play, role)?.chosen).toBeUndefined();
});

test("arguments go into the first option that takes text, or into the options they name", () => {
  const [leaf] = commandLeaves([play]);
  expect([...typedFields(leaf, "never gonna: give")]).toEqual([["query", "never gonna: give"]]);
  expect([...typedFields(leaf, "query: never gonna shuffle:true")]).toEqual([["query", "never gonna"], ["shuffle", "true"]]);
  expect([...typedFields(leaf, "https://example.com")]).toEqual([["query", "https://example.com"]]);
  expect([...typedFields(leaf, "")]).toEqual([]);
  expect([...typedFields(commandLeaves([command("7", "ping")])[0], "now")]).toEqual([["", "now"]]);
  expect(typedArgument(leaf, "/play   two  words ")).toBe("two  words");
});
