import type { SoundboardSound } from "@/discord/types";

export type MarkdownNode =
  | { type: "text"; content: string }
  | { type: "strong" | "em" | "u" | "s" | "spoiler" | "blockQuote" | "subtext"; content: MarkdownNode[] }
  | { type: "heading"; level: number; content: MarkdownNode[] }
  | { type: "inlineCode"; content: string }
  | { type: "codeBlock"; lang: string; content: string; inQuote: boolean }
  | { type: "link"; content: MarkdownNode[]; target: string; title?: string; masked: boolean; suppressEmbed?: true }
  | { type: "br" }
  | { type: "newline" }
  | { type: "paragraph"; content: MarkdownNode[] }
  | { type: "list"; ordered: boolean; start?: number; items: MarkdownNode[][] }
  | { type: "mention"; userId: string }
  | { type: "everyone"; text: "@everyone" | "@here" }
  | { type: "roleMention"; roleId: string }
  | { type: "gameMention"; gameId: string }
  | { type: "channelMention"; channelId: string }
  | { type: "commandMention"; commandName: string; commandId: string }
  | { type: "emoji"; name: string; surrogate: string; jumboable?: boolean }
  | { type: "customEmoji"; emojiId: string; name: string; animated: boolean; jumboable?: boolean }
  | { type: "soundboard"; sound: SoundboardSound; jumboable?: boolean }
  | { type: "timestamp"; timestamp: string; format: string }
  | { type: "staticRouteLink"; id: string; itemId?: string }
  | { type: "silentPrefix"; content: string };

export type NodeType = MarkdownNode["type"];

export function* webEmbedTargets(nodes: MarkdownNode[], visibleOnly = false): Generator<string> {
  for (const node of nodes) {
    if (visibleOnly && (node.type === "spoiler" || node.type === "link" && node.masked)) continue;
    if (node.type === "link") {
      if (!node.suppressEmbed && /^https?:\/\//i.test(node.target)) yield node.target;
    } else if (node.type === "list") {
      for (const item of node.items) yield* webEmbedTargets(item, visibleOnly);
    } else if ("content" in node && Array.isArray(node.content)) yield* webEmbedTargets(node.content, visibleOnly);
  }
}
