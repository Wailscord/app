import type { SoundboardSound } from "@/discord/types";
import type { MarkdownNode } from "./ast";
import { contentURL } from "./contentURL";
import { findInlineEmojis, nameToSurrogate } from "./emoji";

export interface ParseState {
  inline?: boolean;
  inQuote?: boolean;
  nested?: boolean;
  allowLinks?: boolean;
  allowEmojiLinks?: boolean;
  resolveSound?: (guildId: string, soundId: string) => SoundboardSound | undefined;
  allowHeading?: boolean;
  allowList?: boolean;
  allowSubtext?: boolean;
  allowEscape?: boolean;
  formatInline?: boolean;
  prevCapture?: RegExpExecArray | null;
  _list?: boolean;
  _listLevel?: number;
  _depth?: number;
}

type Capture = RegExpExecArray;
type Parse = (source: string, state: ParseState) => MarkdownNode[];

export interface Rule {
  order: number;
  requiredFirstCharacters?: string[];
  match: (source: string, state: ParseState, prev: string) => Capture | null;
  quality?: (capture: Capture) => number;
  parse: (capture: Capture, parse: Parse, state: ParseState) => MarkdownNode | MarkdownNode[];
}

export type Rules = Record<string, Rule>;

const inlineRegex = (re: RegExp) => (s: string, st: ParseState) => (st.inline === true ? re.exec(s) : null);
const blockRegex = (re: RegExp) => (s: string, st: ParseState) => (st.inline === true ? null : re.exec(s));
const anyRegex = (re: RegExp) => (s: string) => re.exec(s);

function parseInline(parse: Parse, source: string, state: ParseState): MarkdownNode[] {
  const prev = state.inline;
  state.inline = true;
  const out = parse(source, state);
  state.inline = prev;
  return out;
}

export function parserFor(rules: Rules): (source: string, state?: ParseState) => MarkdownNode[] {
  const names = Object.keys(rules).sort((a, b) => {
    const ra = rules[a];
    const rb = rules[b];
    if (ra.order !== rb.order) return ra.order - rb.order;
    const qa = ra.quality == null ? 1 : 0;
    const qb = rb.quality == null ? 1 : 0;
    return qa !== qb ? qa - qb : a < b ? -1 : 1;
  });
  const byChar = new Map<number, string[]>();
  const general: string[] = [];
  for (const n of names) {
    const chars = rules[n].requiredFirstCharacters;
    if (chars == null) general.push(n);
    else for (const c of chars) byChar.set(c.charCodeAt(0), [...(byChar.get(c.charCodeAt(0)) ?? []), n]);
  }
  const nested: Parse = (source, outer) => {
    const out: MarkdownNode[] = [];
    const depth = (outer._depth ?? 0) + 1;
    if (depth > 1000) return source !== "" ? [{ type: "text", content: source }] : out;
    const state: ParseState = Object.assign(outer, { _depth: depth });
    let src = source;
    while (src !== "") {
      let best: { rule: Rule; capture: Capture } | null = null;
      let bestOrder = 1e5;
      let bestQuality = -1e5;
      for (const list of [byChar.get(src.charCodeAt(0)), general]) {
        if (list == null) continue;
        for (const name of list) {
          const rule = rules[name];
          if (rule.order > bestOrder) break;
          const capture = rule.match(src, state, state.prevCapture?.[0] ?? "");
          if (capture == null) continue;
          const q = rule.quality?.(capture) ?? 0;
          if (rule.order < bestOrder || q > bestQuality) {
            best = { rule, capture };
            bestOrder = rule.order;
            bestQuality = q;
          }
        }
      }
      if (best == null) {
        out.push({ type: "text", content: src });
        break;
      }
      const node = best.rule.parse(best.capture, nested, state);
      if (Array.isArray(node)) out.push(...node);
      else out.push(node);
      state.prevCapture = best.capture;
      src = src.slice(best.capture[0].length);
    }
    state._depth = depth - 1;
    return out;
  };
  return (source, state = {}) => {
    const st: ParseState = { ...state, prevCapture: null };
    return nested(source.replaceAll(/\r\n?/g, "\n").replaceAll("\f", "").replaceAll("\t", "    "), st);
  };
}

export function mergeText(nodes: MarkdownNode[]): MarkdownNode[] {
  const out: MarkdownNode[] = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === "text" && last?.type === "text") out[out.length - 1] = { type: "text", content: last.content + n.content };
    else out.push(n);
  }
  return out;
}

const ORDER = { heading: 0, codeBlock: 4, blockQuote: 6, list: 7, newline: 10, paragraph: 11, escape: 12, autolink: 14, mailto: 15, url: 16, link: 17, em: 21, u: 21, inlineCode: 23, br: 24, text: 25 };

const textOf = (content: string): MarkdownNode => ({ type: "text", content });

const URL_IN_TEXT = /(?:https?|steam):\/\/[^\s<]+[^<.,:;"'\]\s]/;

export function sanitizeURL(raw: string): { target: string; display: string } | null {
  const url = contentURL(raw);
  if (!url) return null;
  const target = url.href;
  url.username = "";
  url.password = "";
  return { target, display: url.href };
}

const escapedPath = /\\|\/(?:\.|%2e){1,2}(?:[/?#]|$)/i;

function linkOrText(raw: string, suppressed = false): MarkdownNode {
  const s = sanitizeURL(raw);
  if (!s) return textOf(raw);
  const node: MarkdownNode = { type: "link", content: [textOf(raw)], target: s.target, masked: false };
  if (suppressed || escapedPath.test(raw)) node.suppressEmbed = true;
  return node;
}

const LINK_TEXT = "(?:\\[[^\\]]*\\]|[^\\[\\]]|\\](?=[^\\[]*\\]))*";
const LINK_HREF = "\\s*(<)?((?:\\([^)]*\\)|[^\\s\\\\()]|\\\\.)*?)>?(?:\\s+['\"]([\\s\\S]*?)['\"])?\\s*";
const LINK_RE = new RegExp(`^\\[(${LINK_TEXT})\\]\\(${LINK_HREF}\\)`);
const MASKED_CONTENT_TYPES = new Set(["text", "u", "strong", "em", "s", "inlineCode", "spoiler", "br", "timestamp"]);

function maskedContentOk(nodes: MarkdownNode[], emoji: boolean): boolean {
  return nodes.every((n) => {
    if (n.type === "emoji" || n.type === "customEmoji") return emoji;
    if (!MASKED_CONTENT_TYPES.has(n.type)) return false;
    return !("content" in n && Array.isArray(n.content)) || maskedContentOk(n.content, emoji);
  });
}

const link: Rule = {
  order: ORDER.link,
  requiredFirstCharacters: ["["],
  match(src, st) {
    if (st.allowLinks !== true || st.inline !== true || !src.includes("](")) return null;
    return LINK_RE.exec(src);
  },
  parse(c, parse, st) {
    const [whole, text, angle, href, title] = c;
    const raw = href.replaceAll(/\\([^0-9A-Za-z\s])/g, "$1");
    const target = sanitizeURL(raw);
    if (target == null || text.trim() === "" || URL_IN_TEXT.test(text) || (title != null && URL_IN_TEXT.test(title))) return textOf(whole);
    const content = parse(text, { ...st, allowEscape: false, allowLinks: false, resolveSound: undefined });
    if (!maskedContentOk(content, st.allowEmojiLinks === true)) return textOf(whole);
    const node: MarkdownNode = { type: "link", content, target: target.target, title, masked: true };
    if (angle || escapedPath.test(raw)) node.suppressEmbed = true;
    return node;
  },
};

const QUOTE_RE = /^( *>>> +([\s\S]*))|^( *>(?!>>) +[^\n]*(\n *>(?!>>) +[^\n]*)*\n?)/;
const LIST_ITEM = "(?:[*-]|\\d+\\.)";
const LIST_START = new RegExp(`^( *)(${LIST_ITEM}) [\\s\\S]+?(?:\\n(?! )(?!\\1${LIST_ITEM} )|$)`);
const LIST_START_NL = new RegExp(`^\\n( *)(${LIST_ITEM}) [\\s\\S]+?(?:\\n(?! )(?!\\1${LIST_ITEM} )|$)`);
const LIST_BULLET = new RegExp(`^( *)(${LIST_ITEM}) +`);
const TIMESTAMP_RE = /^<t:(-?\d{1,17})(?::(t|T|d|D|f|F|s|S|R))?>/;
const COMMAND_PART = "[-_\\p{Letter}\\p{Number}\\p{sc=Deva}\\p{sc=Thai}]{1,32}";
const COMMAND_RE = new RegExp(`^<\\/(${COMMAND_PART}(?: ${COMMAND_PART})?(?: ${COMMAND_PART})?):(\\d+)>`, "u");

function listParse(c: Capture, parse: Parse, st: ParseState): MarkdownNode {
  const bullet = c[2];
  const ordered = bullet.length > 1;
  const source = c[0].replace(/^\n/, "").replace(/\n{2,}$/, "\n");
  const first = LIST_BULLET.exec(source);
  const indent = first?.[1].length ?? 0;
  const width = first?.[0].length ?? 0;
  const spaces = ` {${indent},${indent + 1}}`;
  const itemRe = new RegExp(`(${spaces})(${LIST_ITEM}) +[^\\n]*(?:\\n(?!${spaces}${LIST_ITEM} )[^\\n]*)*(\\n|$)`, "gm");
  const outdent = new RegExp(`^ {1,${width}}`, "gm");
  const raw = source.match(itemRe) ?? [source];
  let lastLoose = false;
  const items = raw.map((item, i) => {
    const text = item.replace(LIST_BULLET, "").replace(outdent, "");
    const loose = text.includes("\n\n") || (i === raw.length - 1 && lastLoose);
    lastLoose = loose;
    const sub: ParseState = { ...st, _list: true, _listLevel: (st._listLevel ?? 0) + 1, inline: !loose, allowHeading: false };
    const nodes = parse(loose ? text.replace(/ *\n$/, "\n\n") : text.replace(/ *\n$/, ""), sub);
    return nodes.map((n) => (n.type === "text" ? textOf(n.content.replace(/\n+\s*$/, "")) : n));
  });
  return { type: "list", ordered, start: ordered ? Math.min(1e9, Math.max(1, Number(bullet.slice(0, -1)))) : undefined, items };
}

const afterNewline = (prev: string) => prev === "" || prev.endsWith("\n");

export const RULES: Rules = {
  heading: {
    order: ORDER.heading,
    requiredFirstCharacters: [" ", "#"],
    match: (s, st, prev) =>
      st.allowHeading === true && afterNewline(prev) ? /^ *(#{1,3})(?:\s+)((?!\s*#{1,3}\s)[^\n]+?)#*\s*(?:\n|$)/.exec(s) : null,
    parse: (c, parse, st) => ({ type: "heading", level: c[1].length, content: parseInline(parse, c[2].trim(), st) }),
  },
  subtext: {
    order: ORDER.heading,
    requiredFirstCharacters: ["-"],
    match: (s, st, prev) => (st.allowSubtext !== false && afterNewline(prev) ? /^ *-# +((?!-#)[^\n]+)(?:\n|$)/.exec(s) : null),
    parse: (c, parse, st) => ({ type: "subtext", content: parseInline(parse, c[1].trim(), { ...st, allowSubtext: false }) }),
  },
  codeBlock: {
    order: ORDER.codeBlock,
    requiredFirstCharacters: ["`"],
    match: anyRegex(/^```(?:([a-z0-9_+\-.#]+?)\n)?\n*([^\n][^]*?)\n*```/i),
    parse: (c, _p, st) => ({ type: "codeBlock", lang: c[1] ?? "", content: c[2] ?? "", inQuote: st.inQuote === true || st.formatInline === true }),
  },
  soundboard: {
    order: ORDER.codeBlock,
    requiredFirstCharacters: ["<"],
    match: anyRegex(/^<sound:(\d+):(\d+)>/),
    parse([raw, guildId, soundId], _parse, st) {
      const sound = st.resolveSound?.(guildId, soundId);
      return sound && sound.guild_id === guildId && sound.sound_id === soundId ? { type: "soundboard", sound } : textOf(raw);
    },
  },
  customEmoji: {
    order: ORDER.codeBlock,
    requiredFirstCharacters: ["<"],
    match: anyRegex(/^<(a)?:(\w+):(\d+)>/),
    parse: (c) => ({ type: "customEmoji", emojiId: c[3], name: `:${c[2]}:`, animated: c[1] === "a" }),
  },
  blockQuote: {
    order: ORDER.blockQuote,
    requiredFirstCharacters: [" ", ">"],
    match(s, st, prev) {
      if (st.inQuote === true || st.nested === true) return null;
      return /^$|\n *$/.test(prev) ? QUOTE_RE.exec(s) : null;
    },
    parse(c, parse, st) {
      const all = /^ *>>> ?/.test(c[0]);
      const inner = c[0].replace(all ? /^ *>>> ?/ : /^ *> ?/gm, "");
      const content = parse(inner, { ...st, inQuote: true, inline: all ? st.inline : true });
      return { type: "blockQuote", content: content.length > 0 ? content : [textOf(" ")] };
    },
  },
  list: {
    order: ORDER.list,
    requiredFirstCharacters: "\n *-0123456789".split(""),
    match(s, st, prev) {
      if (st.allowList !== true || (st._listLevel ?? 0) >= 11) return null;
      if (s.charCodeAt(0) === 10) return prev === "" || /\n *$/.test(prev) ? null : LIST_START_NL.exec(s);
      const lead = /(?:^|\n)( *)$/.exec(prev);
      if (lead == null || /^[ \t\v\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$/.test(lead[0])) return null;
      return LIST_START.exec(s);
    },
    parse: listParse,
  },
  newline: { order: ORDER.newline, requiredFirstCharacters: ["\n"], match: blockRegex(/^(?:\n *)*\n/), parse: () => ({ type: "newline" }) },
  paragraph: {
    order: ORDER.paragraph,
    match: blockRegex(/^((?:[^\n]|\n(?! *\n))+)(?:\n *)+\n/),
    parse: (c, parse, st) => ({ type: "paragraph", content: parseInline(parse, c[1], st) }),
  },
  escape: {
    order: ORDER.escape,
    requiredFirstCharacters: ["\\"],
    match: (s, st) => (st.allowEscape === false || st.inline !== true ? null : /^\\([^0-9A-Za-z\s])/.exec(s)),
    parse: (c) => textOf(c[1]),
  },
  autolink: {
    order: ORDER.autolink,
    requiredFirstCharacters: ["<"],
    match: inlineRegex(/^<([^: >]+:\/[^ >]+)>/),
    parse: (c) => linkOrText(c[1], true),
  },
  mailto: {
    order: ORDER.mailto,
    requiredFirstCharacters: ["<"],
    match: inlineRegex(/^<([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>/),
    parse: (c) => ({ type: "link", content: [textOf(c[1])], target: c[1].startsWith("mailto:") ? c[1] : `mailto:${c[1]}`, masked: false }),
  },
  tel: {
    order: ORDER.mailto,
    requiredFirstCharacters: ["<"],
    match: inlineRegex(/^<((?:(?:tel|sms):\+?|\+)(?:(?:[0-9]|\([0-9]+\)))(?:[- ./]?(?:[0-9]|\([0-9]+\)))+)>/),
    parse(c) {
      let t = c[1].replaceAll(/[ /]+/g, "-");
      if (!t.startsWith("tel:") && !t.startsWith("sms:")) t = `tel:${t}`;
      return { type: "link", content: [textOf(c[1])], target: t, masked: false };
    },
  },
  url: {
    order: ORDER.url,
    requiredFirstCharacters: ["h", "s"],
    match(s, st) {
      if (st.inline !== true) return null;
      const m = /^((?:https?|steam):\/\/[^\s<]+[^<.,:;"'\]\s])/.exec(s);
      if (m == null) return null;
      let url = m[0];
      let from = 0;
      for (let i = url.length - 1; i >= 0 && url[i] === ")"; i--) {
        const open = url.indexOf("(", from);
        if (open === -1) {
          url = url.slice(0, -1);
          break;
        }
        from = open + 1;
      }
      m[0] = m[1] = url;
      return m;
    },
    parse: (c, _parse, st) => linkOrText(c[1], st.prevCapture?.[0].endsWith("\\")),
  },
  link,
  strong: {
    order: ORDER.em,
    requiredFirstCharacters: ["*"],
    match: inlineRegex(/^\*\*((?:\\[\s\S]|[^\\])+?)\*\*(?!\*)/),
    quality: (c) => c[0].length + 0.1,
    parse: (c, parse, st) => ({ type: "strong", content: parseInline(parse, c[1], st) }),
  },
  em: {
    order: ORDER.em,
    match: inlineRegex(
      /^\b_((?:__|\\[\s\S]|[^\\_])+?)_\b|^\*(?=\S)((?:\*\*|\\[\s\S]|\s+(?:\\[\s\S]|[^\s*\\]|\*\*)|[^\s*\\])+?)\*(?!\*)/,
    ),
    quality: (c) => c[0].length + 0.2,
    parse: (c, parse, st) => ({ type: "em", content: parseInline(parse, c[2] ?? c[1], st) }),
  },
  looseEm: {
    order: ORDER.em,
    match: inlineRegex(/^\*(?=\S)((?:\*\*|\\[\s\S]|\s+(?:\\[\s\S]|[^\s*\\]|\*\*)|[^\s*\\])+?) {1,2}\*(?!\*)/),
    quality: (c) => c[0].length + 0.2,
    parse: (c, parse, st) => ({ type: "em", content: parse(c[1], st) }),
  },
  u: {
    order: ORDER.u,
    requiredFirstCharacters: ["_"],
    match: inlineRegex(/^__((?:\\[\s\S]|[^\\])+?)__(?!_)/),
    quality: (c) => c[0].length,
    parse: (c, parse, st) => ({ type: "u", content: parseInline(parse, c[1], st) }),
  },
  s: {
    order: ORDER.u,
    requiredFirstCharacters: ["~"],
    match: inlineRegex(/^~~([\s\S]+?)~~(?!_)/),
    parse: (c, parse, st) => ({ type: "s", content: parseInline(parse, c[1], st) }),
  },
  inlineCode: {
    order: ORDER.inlineCode,
    requiredFirstCharacters: ["`"],
    match: inlineRegex(/^(`+)([\s\S]*?[^`])\1(?!`)/),
    parse: (c) => ({ type: "inlineCode", content: c[2].replaceAll(/^ (?= *`)|(` *) $/g, "$1") }),
  },
  br: { order: ORDER.br, requiredFirstCharacters: [" "], match: anyRegex(/^ {2,}\n/), parse: () => ({ type: "br" }) },
  timestamp: {
    order: ORDER.text - 1,
    requiredFirstCharacters: ["<"],
    match: anyRegex(TIMESTAMP_RE),
    parse: (c) => (Number.isFinite(Number(c[1]) * 1000) && Math.abs(Number(c[1])) < 8.64e12 ? { type: "timestamp", timestamp: c[1], format: c[2] ?? "f" } : textOf(c[0])),
  },
  emoticon: { order: ORDER.text, requiredFirstCharacters: ["\xaf"], match: anyRegex(/^(\xaf\\_\(\u30c4\)_\/\xaf)/), parse: (c) => textOf(c[1]) },
  roleMention: { order: ORDER.text, requiredFirstCharacters: ["<"], match: anyRegex(/^<@&(\d+)>/), parse: (c) => ({ type: "roleMention", roleId: c[1] }) },
  mention: {
    order: ORDER.text,
    requiredFirstCharacters: ["<", "@"],
    match: anyRegex(/^<@!?(\d+)>|^(@(?:everyone|here))/),
    parse: (c) => (c[1] != null ? { type: "mention", userId: c[1] } : { type: "everyone", text: c[2] as "@everyone" | "@here" }),
  },
  gameMention: { order: ORDER.text, requiredFirstCharacters: ["<"], match: anyRegex(/^<@\$(\d+)>/), parse: (c) => ({ type: "gameMention", gameId: c[1] }) },
  silentPrefix: {
    order: ORDER.text,
    requiredFirstCharacters: ["@"],
    match: (s, _st, prev) => (prev === "" ? /^(@silent(?![^\s]))/.exec(s) : null),
    parse: (c) => ({ type: "silentPrefix", content: c[0] }),
  },
  channelMention: { order: ORDER.text, requiredFirstCharacters: ["<"], match: anyRegex(/^<#(\d+)>/), parse: (c) => ({ type: "channelMention", channelId: c[1] }) },
  commandMention: {
    order: ORDER.text,
    requiredFirstCharacters: ["<"],
    match: anyRegex(COMMAND_RE),
    parse: (c) => ({ type: "commandMention", commandName: c[1], commandId: c[2] }),
  },
  emoji: {
    order: ORDER.text,
    requiredFirstCharacters: [":"],
    match(s) {
      const m = /^:([^\s:]+?(?:::skin-tone-\d)?):/.exec(s);
      return m != null && nameToSurrogate(m[1]) !== "" ? m : null;
    },
    parse: (c) => ({ type: "emoji", name: `:${c[1]}:`, surrogate: nameToSurrogate(c[1]) }),
  },
  spoiler: {
    order: ORDER.text,
    requiredFirstCharacters: ["|"],
    match: anyRegex(/^\|\|([\s\S]+?)\|\|/),
    parse: (c, parse, st) => ({ type: "spoiler", content: parse(c[1], st) }),
  },
  staticRouteLink: {
    order: ORDER.text,
    requiredFirstCharacters: ["<"],
    match: anyRegex(/^<id:(home|browse|customize|guide|linked-roles)(?::(\d+))?>/),
    parse: (c) => ({ type: "staticRouteLink", id: c[1], itemId: c[2] }),
  },
  text: {
    order: ORDER.text,
    match: anyRegex(/^[\s\S]+?(?=[^0-9A-Za-z\s\u00c0-\uffff]|\n\n| {2,}\n|\w+:\S|[0-9]+\.|$)/),
    parse: (c) =>
      findInlineEmojis(c[0]).map((p): MarkdownNode => (p.type === "text" ? textOf(p.text) : { type: "emoji", name: p.name, surrogate: p.surrogate })),
  },
};

function omit(rules: Rules, names: string[]): Rules {
  return Object.fromEntries(Object.entries(rules).filter(([k]) => !names.includes(k)));
}

export const CHANNEL_TOPIC_RULES = omit(RULES, ["inlineCode", "codeBlock", "br", "blockQuote", "subtext", "soundboard", "gameMention"]);
export const EMBED_TITLE_RULES = omit(RULES, ["codeBlock", "br", "mention", "roleMention", "subtext", "soundboard", "gameMention"]);
export const VOICE_CHANNEL_STATUS_RULES = omit(RULES, [
  "inlineCode", "codeBlock", "br", "blockQuote", "autolink", "url", "mention", "roleMention", "channelMention", "subtext", "soundboard",
]);
export const INLINE_REPLY_RULES: Rules = {
  ...omit(RULES, ["blockQuote", "codeBlock", "br"]),
  inlineCode: {
    ...RULES.inlineCode,
    match(s, st, prev) {
      const block = RULES.codeBlock.match(s, st, prev);
      if (block != null) {
        block[2] = block[2] ?? "";
        return block;
      }
      return RULES.inlineCode.match(s, st, prev);
    },
    parse: (c) => ({ type: "inlineCode", content: c.length > 2 && c[0].startsWith("```") ? (c[2] ?? "") : c[2].replaceAll(/^ (?= *`)|(` *) $/g, "$1") }),
  },
};
export const PROFILE_BIO_RULES = omit(RULES, ["codeBlock", "br", "mention", "roleMention", "paragraph", "newline", "soundboard"]);
export const GUILD_EVENT_RULES = omit(RULES, ["codeBlock", "blockQuote", "br"]);
