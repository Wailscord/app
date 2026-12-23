import { describe, expect, it, vi } from "vitest";
import { editorDocument, serializeToken } from "./tokens";
import { findTrigger } from "../autocomplete/trigger";
import { codeAt, markdownLeaves } from "./markdown";
import { deleteAt, snapCaret } from "./ops";

vi.mock("@/platform/native", () => ({ DiscordService: {}, proxied: (u: string) => u }));

const mention = "<@123456789012345678>";

describe("live editor markdown", () => {
  it.each([
    "# Header\n**bold _italic_** and ~~gone~~\n-# details\n",
    `\\*literal* [label](https://example.com) ${mention} ||spoiler||`,
    `a\n\n\`\`\`ts\n  ${mention}\n\n\`\`\`\n\n`,
    "```ts\n  unfinished\n",
    "__underline__ *asterisk* ***nested*** @silent \u{1F604}",
  ])("retains source offsets while editing %s", (source) => {
    const { lines } = editorDocument(source);
    let offset = 0;
    for (const line of lines) {
      expect(line.start).toBe(offset);
      for (const segment of line.segments) {
        expect(segment.start).toBe(offset);
        const raw = segment.kind === "text" ? segment.text : segment.raw;
        expect(source.slice(offset, offset + raw.length)).toBe(raw);
        offset += raw.length;
      }
      expect(line.length).toBe(offset - line.start);
      offset++;
    }
    expect(offset - 1).toBe(source.length);
  });

  it("lets plain input edit serialized mentions without formatting or atomic ranges", () => {
    const source = `**a**\n${mention} \u{1F604}`;
    const { lines, ranges } = editorDocument(source, false);
    expect(lines[0].segments).toEqual([{ kind: "text", start: 0, text: "**a**" }]);
    expect(lines[1].segments).toEqual([{ kind: "text", start: 6, text: `${mention} \u{1F604}` }]);
    expect(deleteAt(source, 10, false, "char", ranges)).toEqual({ value: "**a**\n<@13456789012345678> \u{1F604}", caret: 9 });
  });

  it("keeps nested emphasis around inline elements and allows editing delimiters", () => {
    const source = `**a _nested_ ${mention}**`;
    const { lines, ranges } = editorDocument(source);
    const word = lines[0].segments.find((s) => s.kind === "text" && s.text === "nested");
    expect(word?.className).toContain("bold");
    expect(word?.className).toContain("italics");
    expect(ranges).toEqual([{ start: source.indexOf(mention), end: source.length - 2 }]);
    expect(deleteAt(source, source.length, false, "char").value).toBe(source.slice(0, -1));
    expect(deleteAt(source, source.length - 2, false, "char").value).toBe("**a _nested_ **");
  });

  it("treats a mention as text inside inline and unfinished fenced code", () => {
    for (const prefix of ["`", "```text\n"]) {
      const source = prefix + mention + (prefix === "`" ? "`" : "");
      const caret = prefix.length + 4;
      expect(snapCaret(source, caret)).toBe(caret);
      expect(deleteAt(source, caret, false, "char").value).toBe(source.slice(0, caret - 1) + source.slice(caret));
    }
  });

  it("restores adjacent sound pills and deletes only the selected sound at their boundary", () => {
    const first = "<sound:0:1>";
    const second = "<sound:123456789012345678:234567890123456789>";
    const source = `hi\n**${first}${second}**!`;
    const sounds = new Map([
      [first, { guild_id: "0", sound_id: "1", name: "Chime", volume: 1 }],
      [second, { guild_id: "123456789012345678", sound_id: "234567890123456789", name: "Bell", volume: 1 }],
    ]);
    const { lines, ranges } = editorDocument(source, true, { channelId: "chat", leaves: markdownLeaves(source), sounds });
    const rebuilt = lines.map((line) => line.segments.map((s) => s.kind === "text" ? s.text : serializeToken(s)).join("")).join("\n");
    expect(rebuilt).toBe(source);
    const start = source.indexOf(first);
    const middle = source.indexOf(second);
    const end = middle + second.length;
    expect(ranges).toEqual([{ start, end: middle }, { start: middle, end }]);
    expect(snapCaret(source, start + 1, ranges)).toBe(start);
    expect(snapCaret(source, middle - 1, ranges)).toBe(middle);
    expect(deleteAt(source, middle, false, "char", ranges)).toEqual({ value: `hi\n**${second}**!`, caret: start });
    expect(deleteAt(source, middle, true, "char", ranges)).toEqual({ value: `hi\n**${first}**!`, caret: middle });
  });

  it("preserves escaped, literal, unavailable and mismatched tags without exposing a sound", () => {
    const tag = "<sound:0:1>";
    const sounds = new Map([[tag, { guild_id: "0", sound_id: "1", name: "Chime", volume: 1 }]]);
    const source = `\\${tag} \`${tag}\` <sound:0:2> <sound:3:1> <sound:0:1x>\n\`\`\`text\n${tag}`;
    const draft = { channelId: "chat", leaves: markdownLeaves(source), sounds };
    const { lines, ranges } = editorDocument(source, true, draft);
    expect(ranges).toEqual([]);
    expect(lines.map((line) => line.segments.map((s) => s.kind === "text" ? s.text : s.kind).join("")).join("\n")).toBe(source);
    expect(editorDocument(tag).ranges).toEqual([]);
    expect(editorDocument(tag, false, { ...draft, leaves: markdownLeaves(tag) }).ranges).toEqual([]);
    const escaped = `\\\\${tag}`;
    expect(editorDocument(escaped, true, { ...draft, leaves: markdownLeaves(escaped) }).ranges).toEqual([{ start: 2, end: escaped.length }]);
  });

  it("keeps Enter and autocomplete inside fences tied to the caret, not the last line", () => {
    const source = "```js\n@name\n```\n@name";
    expect(codeAt(source, 11)).toBe("block");
    expect(findTrigger(source, 11)).toBeNull();
    expect(findTrigger(source, source.length)?.query).toBe("name");
    expect(codeAt("```js\nunfinished", 16)).toBe("block");
  });

  it("matches grouped paths in the command picker only", () => {
    const source = "/tools channel h";
    expect(findTrigger(source, source.length, "subcommands")?.query).toBe("tools channel h");
    expect(findTrigger(source, source.length, false)).toBeNull();
  });

  it("deletes a complete combining sequence beside a formatting delimiter", () => {
    expect(deleteAt("**a\u0301**", 4, false, "char")).toEqual({ value: "****", caret: 2 });
  });
});
