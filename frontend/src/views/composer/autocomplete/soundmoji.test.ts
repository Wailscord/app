import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SoundboardSound } from "@/discord/types";
import { mergeSettingsLocal, useUserSettingsStore } from "@/stores/userSettings";
import * as soundmoji from "@/views/expression/soundmoji";
import { handleInputKey, insertSuggestion, Suggestions, useAutocomplete } from "../MessageInput";
import { replaceRange } from "../editor/ops";
import { emojiResults, type AutocompleteAction } from "./Autocomplete";
import { findTrigger } from "./trigger";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const channel = { id: "chat", type: 1 } as const;
const sounds: SoundboardSound[] = ["heart beat", "heart song", "heart rhythm", "heart strings", "Heart"].map((name, i) => ({
  guild_id: "0", sound_id: String(i + 1), name, volume: 1,
}));
const groups = [{ id: "0", title: "Sounds", sounds }];

describe("soundmoji autocomplete", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("offers sounds by default only in message contexts and honors the autocomplete opt-out", ({ onTestFinished }) => {
    const before = useUserSettingsStore.getState();
    onTestFinished(() => { useUserSettingsStore.setState(before); });
    useUserSettingsStore.setState({ settings: {} });
    const sending = vi.spyOn(soundmoji, "useSoundmojiSending").mockReturnValue(true);
    vi.spyOn(soundmoji, "useSoundmojiLibrary").mockReturnValue({ groups, loading: false, error: "", retry: vi.fn() });
    function Menu({ mode }: { mode: "compose" | "edit" | "voiceStatus" }) {
      const { ac } = useAutocomplete(channel, ":heart", 6, true, mode);
      return createElement(Suggestions, { ac, pick: vi.fn() });
    }
    const render = (mode: "compose" | "edit" | "voiceStatus") => renderToStaticMarkup(createElement(Menu, { mode }));
    expect(render("compose")).toContain("heart beat");
    expect(render("edit")).toContain("heart beat");
    expect(render("voiceStatus")).not.toContain("heart beat");
    sending.mockReturnValue(false);
    expect(render("edit")).not.toContain("heart beat");
    sending.mockReturnValue(true);
    mergeSettingsLocal({ textAndImages: { includeSoundmojiInAutocomplete: false } });
    expect(render("compose")).not.toContain("heart beat");
  });

  it("keeps emoji and sticker groups before the four best sound matches", () => {
    const stickers = [{ id: "pack", name: "Stickers", stickers: [
      { id: "123", name: "Heart", type: 1, format_type: 1, tags: "heart", description: null },
    ] }];
    const { rows } = emojiResults("heart", stickers, [], groups);
    expect(rows[0].action.kind).toBe("insert");
    expect(rows.slice(-5).map((row) => row.action.kind)).toEqual(["sticker", "soundmoji", "soundmoji", "soundmoji", "soundmoji"]);
    expect(rows.at(-4)?.groupTitle).toBeTruthy();
    expect(rows.at(-4)?.action).toEqual({ kind: "soundmoji", sound: sounds[4] });
    expect(emojiResults("heart", stickers, []).rows.some(({ action }) => action.kind === "soundmoji")).toBe(false);
  });

  it("uses exact names for negative shortcuts", () => {
    const shortcut = { ...sounds[0], name: "-1" };
    const other = { ...sounds[1], name: "-12" };
    const { rows } = emojiResults("-1", [], [], [{ ...groups[0], sounds: [other, shortcut] }]);
    expect(rows.filter(({ action }) => action.kind === "soundmoji").map(({ action }) => action)).toEqual([{ kind: "soundmoji", sound: shortcut }]);
  });

  it.each(["Tab", "Enter"])("replaces only the query with %s and leaves the draft alone after permission loss", (key) => {
    const value = "before :heart!";
    const caret = value.length - 1;
    const trigger = findTrigger(value, caret);
    if (!trigger) throw new Error("Missing emoji trigger");
    const results = emojiResults(trigger.query, [], [], groups);
    const selected = results.rows.findIndex(({ action }) => action.kind === "soundmoji");
    const ac = { trigger, results, open: true, selected, setSelected: vi.fn(), dismiss: vi.fn() };
    const submit = vi.fn();
    const insert = vi.fn((text: string, [a, b]: [number, number] = [caret, caret]) => replaceRange(value, a, b, text));
    const editor = { insert, focus: vi.fn(), caret: () => caret, element: () => null };
    vi.spyOn(soundmoji, "canInsertSoundmoji").mockReturnValueOnce(true).mockReturnValue(false);
    const event = { key, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, preventDefault: vi.fn() };
    const context = { ac, doSubmit: submit, value, caret, pick: (action: AutocompleteAction) => insertSuggestion(editor, channel.id, trigger, action) };
    handleInputKey(event, context);
    expect(insert).toHaveReturnedWith({ value: "before <sound:0:5> !", caret: "before <sound:0:5> ".length });
    handleInputKey(event, context);
    expect(insert).toHaveBeenCalledOnce();
    expect(event.preventDefault).toHaveBeenCalledTimes(2);
    expect(submit).not.toHaveBeenCalled();
  });
});
