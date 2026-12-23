import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ApplicationCommand } from "@/stores/actions/composer";
import { getDraft, setDraft } from "@/stores/local";
import { select, useSelectedChannelStore, useSelectedGuildStore } from "@/stores/selected";
import { Permissions } from "@/utils/permissions";
import { CommandMention } from "./CommandMention";
import { commandTarget, registerCommandTarget, selectMention, useCommandTargets } from "./commandTargets";
import { resolveMention } from "./launcherCommands";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const tools: ApplicationCommand = {
  id: "123", application_id: "app", version: "1", type: 1, name: "tools", description: "Tools",
  options: [{ type: 2, name: "channel", description: "Channel", options: [
    { type: 1, name: "info", description: "Info" },
    { type: 1, name: "history", description: "History", options: [{ type: 4, name: "limit", description: "Limit", required: true }] },
  ] }],
};

function composer(id: string) {
  return {
    channel: { id, guild_id: "guild", type: 0 } as const,
    select: vi.fn(), mentions: true,
  };
}

const app = { id: tools.application_id, name: "Tools", icon: null };
const context = { applications: [app], application_commands: [
  { ...tools, id: "456", application_id: "other" }, tools,
  { ...tools, id: "789", guild_id: "another-guild" },
  { ...tools, id: "234", name: "ping", options: undefined },
] };
const indexes = { context, user: { applications: [], application_commands: [] }, revision: 1 };
const access = { channel: composer("chat").channel, userId: "me", roleIds: [], nsfwAllowed: false,
  grants: Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.USE_APPLICATION_COMMANDS };

describe("command mentions", () => {
  it("renders only readable text without a composer", () => {
    const html = renderToStaticMarkup(<CommandMention commandName="tools channel info" commandId="123" />);
    expect(html).toContain("/tools channel info");
    expect(html).not.toMatch(/button|interactive|tabindex/i);
  });

  it("matches the exact app command and preserves grouped argument definitions", () => {
    const command = resolveMention(indexes, access, "123", "tools channel history");
    expect(command?.root).toBe(tools);
    expect(command?.path.map((option) => option.name)).toEqual(["channel", "history"]);
    expect(command?.options).toMatchObject([{ name: "limit", required: true }]);
    expect(resolveMention(indexes, access, "234", "ping")).toMatchObject({ name: "ping", path: [] });
  });

  it.each([
    ["000", "tools channel history"], ["123", "tools channel old"], ["123", "tools"],
    ["123", "tools channel"], ["123", "tools channel hist"], ["789", "tools channel info"],
    ["456", "tools channel info"],
  ])("rejects unavailable or incomplete commands: %s %s", (id, name) => {
    expect(resolveMention(indexes, access, id, name)).toBeUndefined();
  });

  it("resolves the canonical mention while displaying the translated command path", () => {
    const translated = { ...indexes, context: { ...context, application_commands: [{ ...tools, name_localized: "werkzeug" }] } };
    expect(resolveMention(translated, access, "123", "tools channel info")?.displayName).toBe("werkzeug channel info");
    expect(resolveMention(translated, access, "123", "werkzeug channel info")).toBeUndefined();
  });

  it("requires USE_APPLICATION_COMMANDS for a guild mention even for a personal install", () => {
    const personal = { revision: 1, user: { applications: [app], application_commands: [{ ...tools, integration_types: [1] }] } };
    const name = "tools channel info";
    expect(resolveMention(personal, access, tools.id, name)?.name).toBe(name);
    expect(resolveMention(personal, { ...access, grants: access.grants & ~Permissions.USE_APPLICATION_COMMANDS }, tools.id, name)).toBeUndefined();
  });

  it("never clears a changed draft or selects into a replacement composer after confirmation", () => {
    const target = composer("chat");
    const command = resolveMention(indexes, access, tools.id, "tools channel info");
    if (!command) throw new Error("Missing command");
    const remove = registerCommandTarget(target);
    try {
      setDraft("chat", "new");
      selectMention(target, command, "new");
      expect(getDraft("chat")).toBe("new");
      command.available = () => true;
      selectMention(target, command, "old");
      const replace = registerCommandTarget(composer("chat"));
      try { selectMention(target, command, "new"); } finally { replace(); }
      expect(target.select).not.toHaveBeenCalled();
      expect(getDraft("chat")).toBe("new");
      selectMention(target, command, "new");
      expect(target.select).toHaveBeenCalledWith(command);
      expect(getDraft("chat")).toBe("");
    } finally {
      setDraft("chat", "");
      remove();
    }
  });

  it("a bot profile never replaces the previous chat's draft after switching channels", () => {
    const channelState = useSelectedChannelStore.getState(), guildState = useSelectedGuildStore.getState();
    const target = { ...composer("chat"), mentions: false };
    const remove = registerCommandTarget(target);
    try {
      const command = resolveMention(indexes, access, tools.id, "tools channel info");
      if (!command) throw new Error("Missing command");
      command.available = () => true;
      setDraft("chat", "kept");
      select("guild", "elsewhere");
      selectMention(target, command, "kept", "profile");
      select("guild", "chat");
      selectMention(target, command, "kept", "mention");
      expect(target.select).not.toHaveBeenCalled();
      expect(getDraft("chat")).toBe("kept");
      selectMention(target, command, "kept", "profile");
      expect(target.select).toHaveBeenCalledWith(command);
      expect(getDraft("chat")).toBe("");
    } finally {
      setDraft("chat", "");
      remove();
      useSelectedGuildStore.setState(guildState, true);
      useSelectedChannelStore.setState(channelState, true);
    }
  });

  it("isolates thread, chat and replacement composers when an older instance unmounts", () => {
    const chat = composer("chat");
    const thread = composer("thread");
    const replacement = composer("chat");
    const current = (id?: string) => commandTarget(useCommandTargets.getState(), id);
    const removeChat = registerCommandTarget(chat);
    const removeThread = registerCommandTarget(thread);
    const removeReplacement = registerCommandTarget(replacement);
    try {
      expect(current()).toBeUndefined();
      expect(current("other")).toBeUndefined();
      expect(current("chat")).toBe(replacement);
      removeChat();
      expect(current("chat")).toBe(replacement);
      removeReplacement();
      expect(current("chat")).toBeUndefined();
      expect(current("thread")).toBe(thread);
    } finally {
      removeChat();
      removeThread();
      removeReplacement();
    }
  });

  it("uses member and channel overrides rather than only the default permission mask", () => {
    function mention(command: ApplicationCommand) {
      return resolveMention({ ...indexes, context: { ...context, application_commands: [command] } }, access, "123", "tools channel info");
    }
    expect(mention({ ...tools, default_member_permissions: "0" })).toBeUndefined();
    expect(mention({ ...tools, default_member_permissions: "0", permissions: { user: true } })?.root.id).toBe(tools.id);
    expect(mention({ ...tools, permissions: { channels: { chat: false }, user: true } })).toBeUndefined();
    expect(mention({ ...tools, nsfw: true })).toBeUndefined();
  });
});
