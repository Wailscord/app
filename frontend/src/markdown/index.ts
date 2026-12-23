import type { MarkdownNode } from "./ast";
import {
  CHANNEL_TOPIC_RULES,
  EMBED_TITLE_RULES,
  GUILD_EVENT_RULES,
  INLINE_REPLY_RULES,
  PROFILE_BIO_RULES,
  RULES,
  VOICE_CHANNEL_STATUS_RULES,
  mergeText,
  parserFor,
  type ParseState,
} from "./parser";

export type { MarkdownNode, NodeType } from "./ast";
export { parserFor, sanitizeURL, RULES, type ParseState, type Rule, type Rules } from "./parser";
export { findInlineEmojis, nameToSurrogate, surrogateToName } from "./emoji";
export { emojiImageURL } from "./emojiImage";
export { Markdown, MarkdownHighlight, MarkdownNodes, type MarkdownProps } from "./render";

const parseMessageRules = parserFor(RULES);
const parseTopicRules = parserFor(CHANNEL_TOPIC_RULES);
const parseEmbedTitleRules = parserFor(EMBED_TITLE_RULES);
const parseReplyRules = parserFor(INLINE_REPLY_RULES);
const parseBioRules = parserFor(PROFILE_BIO_RULES);
const parseEventRules = parserFor(GUILD_EVENT_RULES);
const parseStatusRules = parserFor(VOICE_CHANNEL_STATUS_RULES);

const JUMBO_LIMIT = 30;

function jumboCandidate(node: MarkdownNode) {
  return node.type === "emoji" || node.type === "customEmoji" || node.type === "soundboard";
}

export function markJumboable(nodes: MarkdownNode[]): MarkdownNode[] {
  let count = 0;
  for (const n of nodes) {
    if (jumboCandidate(n)) count++;
    else if (n.type !== "text" || n.content.trim() !== "") return nodes;
  }
  if (!count || count > JUMBO_LIMIT) return nodes;
  return nodes.map((n) => jumboCandidate(n) ? { ...n, jumboable: true } : n);
}

export interface MessageParseOptions {
  allowLinks?: boolean;
  allowEmojiLinks?: boolean;
  resolveSound?: ParseState["resolveSound"];
  allowHeading?: boolean;
  allowList?: boolean;
  formatInline?: boolean;
}

export function parseMessage(content: string, o: MessageParseOptions = {}): MarkdownNode[] {
  const state: ParseState = {
    inline: true,
    allowLinks: o.allowLinks ?? true,
    allowEmojiLinks: o.allowEmojiLinks ?? false,
    resolveSound: o.resolveSound,
    allowHeading: o.allowHeading ?? true,
    allowList: o.allowList ?? true,
    formatInline: o.formatInline ?? false,
  };
  const nodes = mergeText(parseMessageRules(content, state));
  return o.formatInline === true ? nodes : markJumboable(nodes);
}

const inline = (allowLinks: boolean): ParseState => ({ inline: true, allowLinks, allowHeading: false, allowList: false });

export const parseTopic = (text: string) => mergeText(parseTopicRules(text, inline(true)));
export const parseEmbedTitle = (text: string) => mergeText(parseEmbedTitleRules(text, inline(false)));
export const parseEmbedDescription = (text: string) =>
  mergeText(parseMessageRules(text, { inline: true, allowLinks: true, allowHeading: true, allowList: true }));
export const parseInlineReply = (text: string) => mergeText(parseReplyRules(text, { ...inline(false), formatInline: true }));
export const parseBio = (text: string) => mergeText(parseBioRules(text, inline(true)));
export const parseGuildEvent = (text: string) => mergeText(parseEventRules(text, inline(true)));
export const parseVoiceChannelStatus = (text: string) => mergeText(parseStatusRules(text, inline(false)));
