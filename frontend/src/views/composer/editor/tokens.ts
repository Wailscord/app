import type { SoundboardSound } from "@/discord/types";
import { soundmojiText } from "@/views/expression/soundmoji";
import { findInlineEmojis } from "@/markdown";
import { markdownLeaves, type Leaf } from "./markdown";

export type InlineToken =
  | { kind: "user"; id: string }
  | { kind: "role"; id: string }
  | { kind: "channel"; id: string }
  | { kind: "game"; id: string }
  | { kind: "timestamp"; timestamp: string; format?: string }
  | { kind: "customEmoji"; id: string; name: string; animated: boolean }
  | { kind: "emoji"; surrogate: string; name: string }
  | { kind: "soundboard"; sound: SoundboardSound; channelId: string }
  | { kind: "textMention"; text: string };

export type Segment = ({ kind: "text"; text: string; start: number } | (InlineToken & { raw: string; start: number })) & { className?: string };

export function serializeToken(token: InlineToken): string {
  switch (token.kind) {
    case "user":
      return `<@${token.id}>`;
    case "role":
      return `<@&${token.id}>`;
    case "channel":
      return `<#${token.id}>`;
    case "game":
      return `<@$${token.id}>`;
    case "timestamp":
      return token.format ? `<t:${token.timestamp}:${token.format}>` : `<t:${token.timestamp}>`;
    case "customEmoji":
      return `<${token.animated ? "a" : ""}:${token.name}:${token.id}>`;
    case "emoji":
      return token.surrogate;
    case "soundboard":
      return soundmojiText(token.sound);
    case "textMention":
      return token.text;
  }
}

const MARKUP = /<@!?(\d{17,20})>|<@&(\d{17,20})>|<#(\d{17,20})>|<(a?):(\w{2,32}):(\d{17,20})>|<@\$(\d{1,20})>|<t:(-?\d{1,13})(?::([tTdDfFsSR]))?>/g;

function textAndEmoji(text: string, start: number, out: Segment[]): void {
  let at = start;
  for (const part of findInlineEmojis(text)) {
    if (part.type === "text") {
      const last = out.at(-1);
      if (last?.kind === "text") last.text += part.text;
      else out.push({ kind: "text", text: part.text, start: at });
      at += part.text.length;
    } else {
      out.push({ kind: "emoji", surrogate: part.surrogate, name: part.name, raw: part.surrogate, start: at });
      at += part.surrogate.length;
    }
  }
}

function markupToken(m: RegExpExecArray): InlineToken {
  if (m[1] != null) return { kind: "user", id: m[1] };
  if (m[2] != null) return { kind: "role", id: m[2] };
  if (m[3] != null) return { kind: "channel", id: m[3] };
  if (m[7] != null) return { kind: "game", id: m[7] };
  if (m[8] != null) return { kind: "timestamp", timestamp: m[8], format: m[9] };
  return { kind: "customEmoji", animated: m[4] === "a", name: m[5], id: m[6] };
}

export function segmentLine(line: string, offset = 0): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  MARKUP.lastIndex = 0;
  for (let m = MARKUP.exec(line); m != null; m = MARKUP.exec(line)) {
    if (m.index > last) textAndEmoji(line.slice(last, m.index), offset + last, out);
    out.push({ ...markupToken(m), raw: m[0], start: offset + m.index });
    last = m.index + m[0].length;
  }
  if (last < line.length) textAndEmoji(line.slice(last), offset + last, out);
  return out;
}

export interface TokenRange {
  start: number;
  end: number;
}

export interface SoundmojiDraft {
  channelId: string;
  leaves: Leaf[];
  sounds?: ReadonlyMap<string, SoundboardSound>;
}

export function editorDocument(value: string, rich = true, soundmoji?: SoundmojiDraft) {
  const ranges: TokenRange[] = [];
  const lines: { start: number; length: number; segments: Segment[] }[] = [];
  let line = { start: 0, length: 0, segments: [] as Segment[] };
  lines.push(line);
  const leaves: Leaf[] = rich ? soundmoji?.leaves ?? markdownLeaves(value) : [{ type: "text", content: value, literal: true }];
  for (const leaf of leaves) {
    if (leaf.soundboard && soundmoji) {
      const sound = soundmoji.sounds?.get(leaf.content);
      if (sound) {
        const start = line.start + line.length;
        line.segments.push({ kind: "soundboard", sound, channelId: soundmoji.channelId, start, raw: leaf.content, className: leaf.className });
        line.length += leaf.content.length;
        ranges.push({ start, end: start + leaf.content.length });
        continue;
      }
    }
    const parts = leaf.content.split("\n");
    for (let i = 0; i < parts.length; i++) {
      if (i !== 0) {
        line = { start: line.start + line.length + 1, length: 0, segments: [] };
        lines.push(line);
      }
      const text = parts[i];
      if (!text) continue;
      const start = line.start + line.length;
      line.length += text.length;
      if (leaf.literal) line.segments.push({ kind: "text", start, text, className: leaf.className });
      else for (const s of segmentLine(text, start)) {
        s.className = leaf.className;
        line.segments.push(s);
        if (s.kind !== "text") ranges.push({ start: s.start, end: s.start + s.raw.length });
      }
    }
  }
  return { lines, ranges };
}

export function atomicRanges(value: string): TokenRange[] {
  return editorDocument(value).ranges;
}
