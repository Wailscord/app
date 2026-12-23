import { assert, describe, expect, it, vi } from "vitest";
import { activeFormats, indentCode, toggleFormat } from "./formatting";
import { overflowStart, snapRange } from "./ops";

vi.mock("@/platform/native", () => ({ DiscordService: {}, proxied: (u: string) => u }));

it("selects complete graphemes and mentions even across the message limit", () => {
  expect(overflowStart("abcde", 3)).toBe(3);
  expect(overflowStart("ab\u{1D11E}cd", 3)).toBe(2);
  expect(overflowStart("abe\u0301cd", 3)).toBe(2);
  expect(overflowStart("abc <@123456789012345678> more", 9)).toBe(4);
});

describe("inline formatting", () => {
  it.each([
    ["bold", "a **word**!", 4, 8],
    ["italics", "a *word*!", 3, 7],
    ["underline", "a __word__!", 4, 8],
    ["strikethrough", "a ~~word~~!", 4, 8],
    ["inlineCode", "a `word`!", 3, 7],
    ["spoiler", "a ||word||!", 4, 8],
  ] as const)("keeps the selected text and caret when toggling %s", (format, value, start, caret) => {
    const edit = toggleFormat("a word!", 2, 6, format);
    expect(edit).toEqual({ value, start, caret });
    expect(activeFormats(edit.value, edit.start, edit.caret)).toEqual(new Set([format]));
    expect(toggleFormat(edit.value, edit.start, edit.caret, format)).toEqual({ value: "a word!", start: 2, caret: 6 });
  });

  it.each([
    ["||***word***||", "bold", "||*word*||"],
    ["||***word***||", "italics", "||**word**||"],
    ["||***word***||", "spoiler", "***word***"],
    ["___word___", "underline", "_word_"],
    ["___word___", "italics", "__word__"],
  ] as const)("removes only the requested layer from %s (%s)", (value, format, expected) => {
    const start = value.indexOf("word");
    const edit = toggleFormat(value, start, start + 4, format);
    expect(edit.value).toBe(expected);
    expect(edit.value.slice(edit.start, edit.caret)).toBe("word");
  });

  it("maps endpoints inside a delimiter or outside both delimiters", () => {
    for (const [start, end] of [[0, 8], [1, 7], [0, 6], [2, 8]]) {
      expect(toggleFormat("**word**", start, end, "bold")).toEqual({ value: "word", start: 0, caret: 4 });
    }
  });

  it("does not strip a closing and opening marker belonging to different words", () => {
    const source = "**left**middle**right**";
    expect(activeFormats(source, 8, 14).has("bold")).toBe(false);
    expect(toggleFormat(source, 8, 14, "bold").value).toBe("**left****middle****right**");
  });

  it.each([
    ["\\*word*", "italics", "*"], ["`*word*`", "italics", "*"],
    ["****word****", "bold", "**"], ["```word```", "inlineCode", "`"],
  ] as const)("keeps adjacent literal syntax in %s", (value, format, marker) => {
    const start = value.indexOf("word");
    expect(activeFormats(value, start, start + 4).has(format)).toBe(false);
    expect(toggleFormat(value, start, start + 4, format).value).toBe(value.replace("word", `${marker}word${marker}`));
  });

  it("leaves a collapsed caret between new markers and can undo the empty pair", () => {
    const edit = toggleFormat("ab", 1, 1, "bold");
    expect(edit).toEqual({ value: "a****b", start: 3, caret: 3 });
    expect(toggleFormat(edit.value, edit.start, edit.caret, "bold")).toEqual({ value: "ab", start: 1, caret: 1 });
    expect(toggleFormat("**text**", 1, 1, "italics")).toEqual({ value: "****text**", start: 2, caret: 2 });
  });

  it("wraps the complete snapped mention rather than slicing through its id", () => {
    const mention = "<@123456789012345678>";
    const value = `hi ${mention}!`;
    const [start, end] = snapRange(value, 6, 12);
    expect(toggleFormat(value, start, end, "spoiler")).toEqual({ value: `hi ||${mention}||!`, start: 5, caret: 5 + mention.length });
  });
});

describe("block quotes", () => {
  it("fills only unquoted lines of a mixed selection, then removes all selected prefixes", () => {
    const value = "before\n> alpha\n\nbeta\nafter";
    const start = value.indexOf("pha");
    const end = value.indexOf("ta");
    expect(activeFormats(value, start, end).has("blockQuote")).toBe(false);
    const edit = toggleFormat(value, start, end, "blockQuote");
    expect(edit).toEqual({ value: "before\n> alpha\n> \n> beta\nafter", start, caret: end + 4 });
    expect(activeFormats(edit.value, edit.start, edit.caret).has("blockQuote")).toBe(true);
    expect(toggleFormat(edit.value, edit.start, edit.caret, "blockQuote")).toEqual({
      value: "before\nalpha\n\nbeta\nafter", start: start - 2, caret: end - 2,
    });
  });

  it("tracks the first body character and clamps a caret inside a removed prefix", () => {
    expect(toggleFormat("\nx", 0, 2, "blockQuote")).toEqual({ value: "> \n> x", start: 2, caret: 6 });
    expect(toggleFormat("> text", 1, 1, "blockQuote")).toEqual({ value: "text", start: 0, caret: 0 });
  });
});

describe("code indentation", () => {
  it("inserts two spaces at the caret, also inside an unfinished fence", () => {
    expect(indentCode("```ts\nfoo", 7, 7, false)).toEqual({ value: "```ts\nf  oo", start: 9, caret: 9 });
    expect(indentCode("```\n", 4, 4, false)).toEqual({ value: "```\n  ", start: 6, caret: 6 });
  });

  it("indents the selected lines, keeping column zero before the new indentation", () => {
    const value = "```ts\nabc\ndef\n```";
    const edit = indentCode(value, 6, 12, false);
    expect(edit).toEqual({ value: "```ts\n  abc\n  def\n```", start: 6, caret: 16 });
    assert.isDefined(edit);
    expect(indentCode(edit.value, edit.start, edit.caret, true)).toEqual({ value, start: 6, caret: 12 });
    expect(indentCode(value, 7, 10, false)).toEqual({ value: "```ts\n  abc\n  def\n```", start: 9, caret: 12 });
  });

  it("outdents only two-space prefixes and consumes Shift+Tab even if unchanged", () => {
    const value = "```\n  a\n b\n```";
    expect(indentCode(value, 5, 10, true)).toEqual({ value: "```\na\n b\n```", start: 4, caret: 8 });
    expect(indentCode(value, 9, 9, true)).toEqual({ value, start: 9, caret: 9 });
  });

  it("lets Tab pass through on fence lines, inline code and selections crossing a fence", () => {
    const value = "```\nx\n```\n```\ny\n```";
    for (const [start, end] of [[3, 3], [6, 6], [4, 7], [4, 15]]) expect(indentCode(value, start, end, false)).toBeUndefined();
    expect(indentCode("`text`", 2, 2, false)).toBeUndefined();
    expect(indentCode("\\```\nplain", 7, 7, false)).toBeUndefined();
  });
});
