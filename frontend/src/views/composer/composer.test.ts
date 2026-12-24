import { describe, expect, it, vi } from "vitest";

vi.mock("@/platform/native", () => ({
  AppService: { setLocation: vi.fn(async () => undefined) },
  DiscordService: {},
  proxied: (u: string) => u,
}));

import { findTrigger } from "./autocomplete/trigger";
import { atomicRanges, segmentLine, serializeToken } from "./editor/tokens";
import { convertEmojiNames } from "./editor/emojiNames";
import { deleteAt, snapCaret } from "./editor/ops";
import { prepareContent } from "./content";
import { registerComposerShortcuts, runComposerShortcut, toggleCombinedPicker, useComposerStore } from "./store";
import { mergeSettingsLocal, useUserSettingsStore } from "@/stores/userSettings";
import { trackUse, frecencyScore } from "@/utils/frecency";
import { searchEmojis, type PickerEmoji } from "@/views/expression/emojiData";

const USER = "123456789012345678";
const ROLE = "223456789012345678";
const CHANNEL = "323456789012345678";
const EMOJI = "423456789012345678";

describe("composer shortcuts", () => {
  it("reopens the previous tab on a new channel without storing where the picker was used", ({ onTestFinished }) => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) });
    onTestFinished(() => { useComposerStore.getState().closePicker(); vi.unstubAllGlobals(); });
    useComposerStore.getState().togglePicker(CHANNEL, "sticker");
    toggleCombinedPicker(CHANNEL);
    expect(useComposerStore.getState().picker).toBeNull();
    expect([...storage.values()].join("")).not.toContain(CHANNEL);
    toggleCombinedPicker("different");
    expect(useComposerStore.getState().picker).toEqual({ view: "sticker", channelId: "different" });
    toggleCombinedPicker(CHANNEL);
    expect(useComposerStore.getState().picker).toEqual({ view: "sticker", channelId: CHANNEL });
  });
  it("restricts active command fields to the emoji picker", () => {
    const remove = registerComposerShortcuts(CHANNEL, { emojiOnly: true });
    try {
      runComposerShortcut(CHANNEL, "gif");
      runComposerShortcut(CHANNEL, "sticker");
      expect(useComposerStore.getState().picker).toBeNull();
      runComposerShortcut(CHANNEL, "emoji");
      expect(useComposerStore.getState().picker).toEqual({ channelId: CHANNEL, view: "emoji" });
    } finally {
      remove();
      useComposerStore.setState({ picker: null });
    }
  });

  it("switches tabs without closing and ignores a detached side thread", () => {
    const main = registerComposerShortcuts(CHANNEL, {});
    const thread = registerComposerShortcuts("thread", {});
    try {
      runComposerShortcut(CHANNEL, "emoji");
      runComposerShortcut(CHANNEL, "gif");
      expect(useComposerStore.getState().picker).toEqual({ channelId: CHANNEL, view: "gif" });
      thread();
      runComposerShortcut("thread", "sticker");
      expect(useComposerStore.getState().picker).toEqual({ channelId: CHANNEL, view: "gif" });
      runComposerShortcut(CHANNEL, "gif");
      expect(useComposerStore.getState().picker).toBeNull();
    } finally {
      thread();
      main();
      useComposerStore.getState().closePicker();
    }
  });
});

describe("findTrigger", () => {
  it("opens commands only for a slash at the start of the input", () => {
    expect(findTrigger("/ban", 4)).toEqual({ type: "commands", query: "ban", start: 0, end: 4 });
    expect(findTrigger("hi /ban", 7)).toBeNull();
    expect(findTrigger("/ban user", 9)).toBeNull();
    expect(findTrigger("/ban", 4, false)).toBeNull();
  });

  it("finds mention, channel and emoji sentinels at the start of the current word", () => {
    expect(findTrigger("hey @", 5)).toEqual({ type: "mentions", query: "", start: 4, end: 5 });
    expect(findTrigger("go #gen", 7)).toEqual({ type: "channels", query: "gen", start: 3, end: 7 });
    expect(findTrigger("a@b", 3)).toBeNull();
    expect(findTrigger("@bob and", 8)).toBeNull();
  });

  it("needs two characters before emoji results and stops at a closing colon", () => {
    expect(findTrigger("nice :s", 7)).toBeNull();
    expect(findTrigger("nice :sm", 8)).toEqual({ type: "emojis", query: "sm", start: 5, end: 8 });
    expect(findTrigger(":smile:", 7)).toBeNull();
  });

  it("starts a word after an emoji, a mention or a bracket like Discord", () => {
    expect(findTrigger("\u{1F600}:smi", 6)).toEqual({ type: "emojis", query: "smi", start: 2, end: 6 });
    expect(findTrigger(`<:blob:${EMOJI}>:smi`, EMOJI.length + 12)).toMatchObject({ type: "emojis", query: "smi", start: EMOJI.length + 8 });
    expect(findTrigger(`<@${USER}>@al`, USER.length + 6)).toMatchObject({ type: "mentions", query: "al" });
    expect(findTrigger("see (:smi", 9)).toMatchObject({ type: "emojis", query: "smi", start: 5 });
    expect(findTrigger("hello:smi", 9)).toBeNull();
    expect(findTrigger("\u{1F600}", 2)).toBeNull();
  });

  it("uses the word before the caret, not the end of the value", () => {
    expect(findTrigger("@ali tail", 4)).toEqual({ type: "mentions", query: "ali", start: 0, end: 4 });
  });
});

describe("mention serialization", () => {
  it("serializes inline elements to message markup", () => {
    expect(serializeToken({ kind: "user", id: USER })).toBe(`<@${USER}>`);
    expect(serializeToken({ kind: "role", id: ROLE })).toBe(`<@&${ROLE}>`);
    expect(serializeToken({ kind: "channel", id: CHANNEL })).toBe(`<#${CHANNEL}>`);
    expect(serializeToken({ kind: "customEmoji", id: EMOJI, name: "blob", animated: false })).toBe(`<:blob:${EMOJI}>`);
    expect(serializeToken({ kind: "customEmoji", id: EMOJI, name: "blob", animated: true })).toBe(`<a:blob:${EMOJI}>`);
  });

  it("parses markup back into elements with their offsets", () => {
    const line = `hi <@!${USER}> in <#${CHANNEL}> <a:blob:${EMOJI}>`;
    const segs = segmentLine(line);
    expect(segs.map((s) => s.kind)).toEqual(["text", "user", "text", "channel", "text", "customEmoji"]);
    const user = segs[1];
    expect(user.kind === "user" && user.id).toBe(USER);
    expect(segs[3].start).toBe(line.indexOf("<#"));
    const emoji = segs[5];
    expect(emoji.kind === "customEmoji" && emoji.animated).toBe(true);
  });

  it("round-trips a value through segments", () => {
    const value = `<@&${ROLE}> ok <:blob:${EMOJI}>`;
    const rebuilt = segmentLine(value)
      .map((s) => (s.kind === "text" ? s.text : serializeToken(s)))
      .join("");
    expect(rebuilt).toBe(value);
  });

  it("deletes and moves around inline elements as a whole", () => {
    const value = `a <@${USER}>`;
    const [range] = atomicRanges(value);
    expect(range).toEqual({ start: 2, end: value.length });
    expect(deleteAt(value, value.length, false, "char")).toEqual({ value: "a ", caret: 2 });
    expect(snapCaret(value, 5)).toBe(2);
    expect(snapCaret(value, value.length - 2)).toBe(value.length);
  });

  it("sends names with a single letter as emoji too", () => {
    expect(prepareContent(":b: :x: :q: 12:30:45 pi\u00F1ata", null)).toBe("\u{1F171}\uFE0F \u274C :q: 12:30:45 pi\u00F1ata");
  });

  it("turns a name into its emoji as soon as the last colon is there", () => {
    const names: Record<string, string> = { b: "\u{1F171}\uFE0F", smile: "\u{1F604}", blob: `<:blob:${EMOJI}>` };
    const type = (value: string, from: number, caret = value.length) => convertEmojiNames({ value, caret }, from, (name) => names[name]);
    expect(type(":b:", 2)).toEqual({ value: names.b, caret: names.b.length });
    expect(type("a :blob: c", 7, 8)).toEqual({ value: `a ${names.blob} c`, caret: 2 + names.blob.length });
    expect(type("x:b: y", 1, 2)).toEqual({ value: `x${names.b} y`, caret: 1 + names.b.length });
    expect(type("\u00E1 :b: and :smile::b:", 0)).toEqual({ value: `\u00E1 ${names.b} and ${names.smile}${names.b}`, caret: 9 + names.b.length * 2 });
    expect(type(":nope:b:", 7)).toEqual({ value: `:nope${names.b}`, caret: 5 + names.b.length });
    for (const [value, from] of [[":b: ", 3], ["`:b:`", 4], ["a `:b:", 5], ["``x :b:", 6], ["```\n:b:", 6], [":q:", 2], ["fe80::a:", 7], ["1:100:", 5], [`<:b:`, 3], [":b", 1]] as const) expect(type(value, from)).toBeUndefined();
  });

  it("keeps code untouched when converting emoji names", () => {
    expect(prepareContent("hi :smile: `:smile:`", null)).toBe("hi \u{1F604} `:smile:`");
  });
});

describe("emoticon conversion", () => {
  it("converts faces at word boundaries without changing markup, times or mentions", () => {
    expect(prepareContent(`:) **;-)** 8:30 <@${USER}> :D! <3`, null))
      .toBe(`\u{1F642} **\u{1F609}** 8:30 <@${USER}> \u{1F603}! \u2764\uFE0F`);
  });

  it("leaves escaped text, links and code alone", () => {
    const raw = "\\:) \\<3 \\:smile: `:)` ``:D ` ;)`` https://example.org/:smile:/foo/:) https://example.org/<3 [url](https://example.org/:smile:)";
    expect(prepareContent(`${raw} :)\n\`\`\`js\n:D <3`, null)).toBe(`${raw} \u{1F642}\n\`\`\`js\n:D <3`);
  });

  it("keeps emoji names available with conversion off", () => {
    const before = useUserSettingsStore.getState();
    try {
      mergeSettingsLocal({ textAndImages: { convertEmoticons: false } });
      expect(prepareContent(":) :smile: <3", null)).toBe(":) \u{1F604} <3");
    } finally {
      useUserSettingsStore.setState(before);
    }
  });
});

describe("searchEmojis", () => {
  const unicode = (names: string[], i: number): PickerEmoji => ({ type: "unicode", index: i, names, surrogates: String(i) });
  const pool = [unicode(["smiley_cat"], 1), unicode(["smile"], 2), unicode(["grinning_smile"], 3), unicode(["bus"], 4)];

  it("ranks exact names over word matches over substrings", () => {
    expect(searchEmojis("smile", pool, () => null).map((e) => e.type === "unicode" && e.names[0])).toEqual(["smile", "grinning_smile", "smiley_cat"]);
  });

  it("boosts frequently used emoji by their frecency score", () => {
    const order = searchEmojis("smile", pool, (key) => (key === "smiley_cat" ? 1000 : null));
    expect(order[0].type === "unicode" && order[0].names[0]).toBe("smiley_cat");
  });

  it("matches without underscores and respects the limit", () => {
    expect(searchEmojis("grinningsm", pool, () => null)).toHaveLength(1);
    expect(searchEmojis("s", pool, () => null, 2)).toHaveLength(2);
  });

  it("scores recent uses higher than old ones", () => {
    const now = Date.UTC(2026, 0, 31);
    const fresh = trackUse({}, "smile", now).smile;
    const old = trackUse({}, "smile", now - 60 * 86_400_000).smile;
    expect(frecencyScore(fresh, now)).toBe(100);
    expect(frecencyScore(old, now)).toBe(10);
  });
});
