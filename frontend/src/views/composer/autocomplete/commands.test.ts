import { describe, expect, it, vi } from "vitest";
import { setLocale } from "@/i18n";
import { executeCommand, fetchAppCommandIndex, fetchCommandIndex, fetchUserCommandIndex, invalidateCommandIndexes, type ApplicationCommand, type CommandOption } from "@/stores/actions/composer";
import { commandArguments, commandLeaves } from "./commands";

const { request, sessionId } = vi.hoisted(() => ({ request: vi.fn(), sessionId: vi.fn() }));
let logout: () => void;
vi.mock("@/platform/native", () => ({
  DiscordService: { request, sessionId },
  NativeEvents: { onConnection: (fn: (event: { state: string }) => void) => {
    logout = () => fn({ state: "logged-out" });
    return () => undefined;
  } },
  proxied: (url: string) => url,
}));
const root: ApplicationCommand = { id: "command", version: "1", type: 1, application_id: "app", name: "tools", description: "Tools" };
const channel = { id: "c", guild_id: "g", type: 0 } as const;
const option = (type: number, name: string, extra?: Partial<CommandOption>): CommandOption => ({ type, name, description: name, ...extra });

describe("slash arguments", () => {
  it("keeps an app's /msg out of the picker and command mentions even when the built-in is unavailable", () => {
    const commands = [{ ...root, name: "msg", name_localized: "send" }, { ...root, name_localized: "msg" }, { ...root, name: "msglog" }];
    expect(commandLeaves(commands).map((command) => command.name)).toEqual(["msglog"]);
  });
  it("names both limits when an app sets a minimum and a maximum length", () => {
    const problem = (text: string, limits: Partial<CommandOption>) =>
      commandArguments(commandLeaves([{ ...root, options: [option(3, "text", limits)] }])[0], new Map([["text", text]]));
    expect(problem("ab", { min_length: 3, max_length: 5 })).toMatchObject({ message: "Enter between 3 and 5 characters." });
    expect(problem("ab", { min_length: 4, max_length: 4 })).toMatchObject({ message: "Enter 4 characters." });
    expect(problem("ab", { min_length: 3 })).toMatchObject({ message: "Enter 3 or more characters." });
    expect(problem("abc", { min_length: 3, max_length: 5 })).toMatchObject({ options: [{ value: "abc" }] });
  });
  it("keeps the original root and wraps leaf arguments in the full group path", () => {
    const options = [option(4, "limit", { choices: [{ name: "None", value: 0 }] }), option(5, "details"), option(3, "text"), option(3, "omitted")];
    const command = { ...root, options: [option(2, "channel", { options: [option(1, "history", { options }), option(1, "info")] })] };
    const leaves = commandLeaves([command, { ...root, type: 2 }]);
    expect(leaves.map((leaf) => leaf.name)).toEqual(["tools channel history", "tools channel info"]);
    expect(leaves[0].root).toBe(command);
    const text = "https://example.com/a details:true\n<@123456789012345678>";
    const fields = new Map([["text", text], ["details", "False"], ["limit", "None"]]);
    expect(commandArguments(leaves[0], fields)).toEqual({ files: [], options: [
      { type: 2, name: "channel", options: [{ type: 1, name: "history", options: [
        { type: 4, name: "limit", value: 0 }, { type: 5, name: "details", value: false }, { type: 3, name: "text", value: text },
      ] }] },
    ] });
  });

  it.each<[number, string, Partial<CommandOption>]>([
    [3, "", { required: true }], [3, "x", { min_length: 2 }], [3, "invalid", { choices: [{ name: "Casual", value: "c" }] }],
    [4, "1.5", {}], [4, "9007199254740993", {}], [4, "-1", { min_value: 0 }], [10, "1e999", {}], [10, "3", { max_value: 2 }],
    [5, "truthy", {}], [6, "<@&123456789012345678>", {}], [7, "<@123456789012345678>", {}], [9, "<#123456789012345678>", {}],
  ])("rejects type %i with invalid value %s", (type, text, extra) => {
    const [leaf] = commandLeaves([{ ...root, options: [option(type, "my-arg", extra)] }]);
    expect(commandArguments(leaf, new Map([["my-arg", text]]))).toMatchObject({ name: "my-arg", message: expect.any(String) });
  });

  it("indexes only supplied attachments in schema order and preserves choice wire values", () => {
    const [command] = commandLeaves([{ ...root, options: [
      option(11, "optional"), option(11, "first"), option(3, "tone", { choices: [{ name: "Very formal", value: "formal_1" }] }), option(11, "second"),
    ] }]);
    const a = new File(["a"], "a.txt");
    const b = new File(["b"], "b.txt");
    const fields = new Map<string, string | File>([["second", b], ["tone", "Very formal"], ["first", a]]);
    expect(commandArguments(command, fields)).toEqual({ files: [a, b], options: [
      { type: 11, name: "first", value: 0 }, { type: 3, name: "tone", value: "formal_1" }, { type: 11, name: "second", value: 1 },
    ] });
  });

  it("rejects omitted required arguments and resolves nick mentions without converting snowflakes to numbers", () => {
    const [command] = commandLeaves([{ ...root, options: [option(6, "member", { required: true })] }]);
    expect(commandArguments(command, new Map())).toMatchObject({ name: "member" });
    expect(commandArguments(command, new Map([["member", "<@!123456789012345678>"]]))).toEqual({ files: [], options: [{ type: 6, name: "member", value: "123456789012345678" }] });
  });
});

describe("command session", () => {
  it("displays translated index labels but posts canonical root, group, subcommand, option and choice values", async () => {
    const choices = [{ name: "Rot", name_default: "Red", value: 0 }, { name: "Red", name_default: "Pink", value: 5 }];
    const leaf = option(1, "malen", { name_default: "paint", description_default: "Paint", options: [
      option(4, "farbe", { name_default: "color", description_default: "Color", choices, required: true }),
    ] });
    const translated = { ...root, name: "werkzeug", name_default: "tools", options: [option(2, "bild", { name_default: "image", options: [leaf] })] };
    request.mockResolvedValueOnce({ status: 200, body: { applications: [], application_commands: [translated] } })
      .mockResolvedValueOnce({ status: 204 });
    sessionId.mockResolvedValueOnce("current");
    const commands = await fetchCommandIndex(channel);
    const [command] = commandLeaves(commands.application_commands);
    expect(command).toMatchObject({ name: "tools image paint", displayName: "werkzeug bild malen", description: "malen" });
    expect(command.options[0]).toMatchObject({ name: "color", name_localized: "farbe", description: "Color", description_localized: "farbe" });
    const args = commandArguments(command, new Map([["color", "Red"]]));
    if ("message" in args) throw new Error(args.message);
    await executeCommand(channel, command.root, args.options);
    expect(request.mock.calls.at(-1)?.[3].data).toMatchObject({ name: "tools", application_command: { name: "tools", name_localized: "werkzeug" },
      options: [{ name: "image", options: [{ name: "paint", options: [{ name: "color", value: 5 }] }] }] });
    invalidateCommandIndexes();
    request.mockClear();
  });

  it("does not return pending or cached labels from the previous language", async () => {
    const body = { applications: [], application_commands: [root] };
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    request.mockResolvedValueOnce({ status: 200, body }).mockReturnValueOnce(pending.then(() => ({ status: 200, body })));
    try {
      await fetchCommandIndex(channel);
      const old = fetchUserCommandIndex();
      await setLocale("de");
      finish();
      await expect(old).rejects.toMatchObject({ name: "AbortError" });
      request.mockResolvedValueOnce({ status: 200, body: { ...body, application_commands: [{ ...root, name_localized: "werkzeug" }] } });
      expect(commandLeaves((await fetchCommandIndex(channel)).application_commands)[0].displayName).toBe("werkzeug");
    } finally {
      await setLocale("en-US");
      request.mockClear();
    }
  });

  it("keeps the public and installed indexes separate and discards a pending result after revocation", async () => {
    const fresh = { applications: [], application_commands: [] };
    request.mockResolvedValueOnce({ status: 200, body: { ...fresh, application_commands: [root] } })
      .mockResolvedValueOnce({ status: 200, body: fresh });
    expect((await fetchAppCommandIndex("123")).application_commands).toEqual([root]);
    expect((await fetchUserCommandIndex()).application_commands).toEqual([]);
    expect(request.mock.calls.slice(-2).map((call) => call[1])).toEqual(["/applications/123/application-command-index", "/users/@me/application-command-index"]);
    invalidateCommandIndexes();
    request.mockResolvedValueOnce({ status: 200, body: fresh });
    const pending = fetchUserCommandIndex();
    invalidateCommandIndexes();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    request.mockClear();
  });

  it("handles a pending index and a retry-after without treating either response as a command list", async () => {
    vi.useFakeTimers();
    try {
      const fresh = { applications: [], application_commands: [root] };
      request.mockResolvedValueOnce({ status: 202 }).mockResolvedValueOnce({ status: 429, body: { retry_after: 1 } })
        .mockResolvedValueOnce({ status: 200, body: fresh });
      const result = fetchAppCommandIndex("234");
      await vi.advanceTimersByTimeAsync(5999);
      expect(request).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toEqual(fresh);
    } finally { vi.useRealTimers(); request.mockClear(); }
  });

  it("checks command availability again after the gateway session read", async () => {
    let allowed = true;
    sessionId.mockResolvedValueOnce("current");
    const result = executeCommand(channel, root, [], undefined, () => allowed);
    allowed = false;
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(request).not.toHaveBeenCalled();
  });

  it("sends with the live gateway session, refusing to post while disconnected", async () => {
    request.mockResolvedValue({ status: 204 });
    sessionId.mockResolvedValueOnce("first").mockResolvedValueOnce("resumed").mockResolvedValueOnce("");
    await executeCommand(channel, root, []);
    await executeCommand(channel, root, []);
    await expect(executeCommand(channel, root, [])).rejects.toThrow();
    expect(request.mock.calls.map((call) => call[3].session_id)).toEqual(["first", "resumed"]);
  });

  it("does not reuse another account's index or send an interaction across logout", async () => {
    request.mockClear();
    request.mockResolvedValueOnce({ status: 200, body: { application_commands: [root] } }).mockResolvedValueOnce({ status: 200, body: { application_commands: [] } });
    await fetchCommandIndex(channel);
    sessionId.mockResolvedValueOnce("old");
    const pending = executeCommand(channel, root, []);
    logout();
    await expect(pending).rejects.toThrow();
    expect((await fetchCommandIndex(channel)).application_commands).toEqual([]);
    expect(request.mock.calls.map((call) => call[0])).toEqual(["GET", "GET"]);
  });
});
