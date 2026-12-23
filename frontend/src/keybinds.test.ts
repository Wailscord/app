import { assert, describe, expect, it, vi } from "vitest";
import { emit } from "./stores/dispatcher";
import { isBuiltInShortcut, isTalkBinding, navigationBinding, navigationShortcut, resolveKeybind, saveKeybinds, shortcutFromEvent, shortcutInUse, useKeybinds, type Keybind } from "./keybinds";

const event = {
  code: "KeyK", key: "k", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false,
  isComposing: false, getModifierState: () => false,
};

describe("desktop keybinds", () => {
  it("routes tab chords only for assigned users and falls back to server cycling with one tab", () => {
    expect(resolveKeybind("ctrl+Tab", true, [], 1)).toBe("nextServer");
    expect(resolveKeybind("ctrl+shift+Tab", true, [], 2)).toBe("previousTab");
    expect(resolveKeybind("meta+shift+T", true, [])).toBe("createGroup");
    expect(resolveKeybind("meta+shift+T", true, [], 2)).toBe("reopenTab");
    expect(resolveKeybind("ctrl+W", false, [], 1)).toBeUndefined();
    expect(resolveKeybind("ctrl+W", false, [], 2)).toBe("closeTab");
    const digit = shortcutFromEvent({ ...event, key: "(", code: "Digit9", ctrlKey: true, shiftKey: true }, true);
    assert.isNotNull(digit);
    expect(resolveKeybind(digit, true, [], 2)).toBe("jumpTab");
    expect(resolveKeybind("meta+shift+9", true, [], 2)).toBeUndefined();
    expect(resolveKeybind("ctrl+shift+]", true, [], 2)).toBe("nextServer");
    const saved: Keybind = { action: "mute", shortcut: "ctrl+T", enabled: true };
    expect(resolveKeybind(saved.shortcut, false, [saved], 2)).toBe("mute");
    expect(isBuiltInShortcut(saved.shortcut, true)).toBe(true);
    expect(isBuiltInShortcut(saved.shortcut, false)).toBe(false);
    const custom: Keybind = { action: "newTab", shortcut: "F8", enabled: true };
    expect(resolveKeybind("F8", false, [custom], 1)).toBe("newTab");
    expect(resolveKeybind("F8", true, [custom], 1)).toBeUndefined();
    expect(resolveKeybind("F8", false, [custom])).toBeUndefined();
  });

  it("keeps clip saving out of text fields and respects custom, disabled and conflicting shortcuts", () => {
    const custom: Keybind = { action: "saveClip", shortcut: "F8", enabled: true };
    expect(resolveKeybind("alt+C", false, [])).toBe("saveClip");
    expect(resolveKeybind("alt+C", true, [])).toBeUndefined();
    expect(resolveKeybind("alt+C", false, [custom])).toBeUndefined();
    expect(resolveKeybind("F8", false, [custom])).toBe("saveClip");
    expect(resolveKeybind("alt+C", false, [{ ...custom, enabled: false }])).toBeUndefined();
    expect(resolveKeybind("alt+C", false, [{ action: "mute", shortcut: "alt+C", enabled: true }])).toBe("mute");
  });

  it("reserves neither a custom chord nor a disabled one for the hold wheel", () => {
    const key = { ...event, key: "`", code: "Backquote" };
    const chord = shortcutFromEvent({ ...key, ctrlKey: true });
    assert.isNotNull(chord);
    expect(resolveKeybind(chord, false, [])).toBe("soundboardHold");
    expect(resolveKeybind(chord, true, [])).toBe("soundboardHold");
    expect(shortcutInUse(chord, [])).toBe(false);
    expect(shortcutFromEvent(key)).toBeNull();
    expect(resolveKeybind("meta+`", false, [])).toBeUndefined();
    const user: Keybind = { action: "pushToMute", shortcut: chord, enabled: true };
    expect(resolveKeybind(chord, false, [user])).toBe("pushToMute");
    expect(resolveKeybind(chord, true, [{ ...user, enabled: false }])).toBeUndefined();
  });

  it("leaves typing, focus traversal, composition and AltGr alone", () => {
    expect(shortcutFromEvent(event)).toBeNull();
    expect(shortcutFromEvent({ ...event, shiftKey: true })).toBeNull();
    expect(shortcutFromEvent({ ...event, key: "Tab" })).toBeNull();
    expect(shortcutFromEvent({ ...event, key: "Tab", shiftKey: true })).toBeNull();
    expect(shortcutFromEvent({ ...event, key: "Escape", isComposing: true })).toBeNull();
    expect(shortcutFromEvent({ ...event, ctrlKey: true, altKey: true, getModifierState: () => true })).toBeNull();
  });

  it("keeps Option-modified letters stable and requires an exact shortcut", () => {
    const shortcut = shortcutFromEvent({ ...event, altKey: true, key: "˚" });
    assert.isNotNull(shortcut);
    expect(shortcut).toBe("alt+K");
    const binding: Keybind = { action: "nextChannel", enabled: true, shortcut: "alt+K" };
    expect(resolveKeybind(shortcut, false, [binding])).toBe("nextChannel");
    expect(resolveKeybind(shortcut, true, [binding])).toBeUndefined();
    expect(resolveKeybind(shortcut, false, [{ ...binding, enabled: false }])).toBeUndefined();
    expect(resolveKeybind("alt+shift+K", false, [binding])).toBeUndefined();
  });

  it.each(["pushToTalk", "pushToTalkPriority", "vadPriority", "pushToMute"] as const)("allows %s while typing and lets it replace a built-in shortcut", (action) => {
    const bindings: Keybind[] = [
      { action, shortcut: "F7", enabled: false },
      { action, shortcut: "F8", enabled: true },
      { action, shortcut: "alt+K", enabled: true },
    ];
    expect(resolveKeybind("F7", false, bindings)).toBeUndefined();
    expect(resolveKeybind("F8", true, bindings)).toBe(action);
    expect(resolveKeybind("alt+K", false, bindings)).toBe(action);
    expect(resolveKeybind("shift+F8", true, bindings)).toBeUndefined();
    expect(shortcutInUse("alt+K", bindings, bindings[1])).toBe(true);
    expect(resolveKeybind("F1", true, [{ action, shortcut: "F1", enabled: true }])).toBe(action);
    expect(resolveKeybind("F1", true, [{ action, shortcut: "F1", enabled: false }])).toBe("help");
  });

  it("leaves unassigned and incomplete voice shortcuts inactive", () => {
    const binding: Keybind = { action: "switchVoice", shortcut: "F8", enabled: true };
    expect(resolveKeybind("F8", false, [binding])).toBeUndefined();
    expect(resolveKeybind("F8", false, [{ ...binding, action: "unassigned" }])).toBeUndefined();
    const ready = { ...binding, channelId: "100" };
    expect(resolveKeybind("F8", false, [ready])).toBe("switchVoice");
    expect(resolveKeybind("F8", true, [ready])).toBeUndefined();
    expect(resolveKeybind("F8", false, [{ ...ready, enabled: false }])).toBeUndefined();
  });

  it("retains old device shortcuts but never shares an account's voice destinations", () => {
    const previous: Keybind = { action: "nextChannel", shortcut: "F7", enabled: true };
    const voice: Keybind = { action: "switchVoice", shortcut: "F8", channelId: "100", enabled: true };
    const storage = new Map([["wailscord:keybinds", JSON.stringify([previous])]]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    const login = (id: string) => emit("READY", { user: { id }, guilds: [], private_channels: [] });
    try {
      login("1");
      expect(useKeybinds.getState()).toEqual([previous]);
      saveKeybinds([previous, voice]);
      emit("LOGOUT", null);
      expect(useKeybinds.getState()).toEqual([]);
      login("2");
      expect(useKeybinds.getState()).toEqual([previous]);
      saveKeybinds([]);
      login("1");
      expect(useKeybinds.getState()).toEqual([previous, voice]);
      login("2");
      expect(useKeybinds.getState()).toEqual([]);
    } finally {
      emit("LOGOUT", null);
      vi.unstubAllGlobals();
    }
  });

  it("offers a priority-only talk shortcut without mistaking activity priority for Push to Talk", () => {
    const bindings: Keybind[] = [
      { action: "pushToTalk", shortcut: "F7", enabled: false },
      { action: "vadPriority", shortcut: "F8", enabled: true },
      { action: "pushToTalkPriority", shortcut: "F9", enabled: true },
    ];
    expect(bindings.find(isTalkBinding)?.shortcut).toBe("F9");
  });

  it("routes chat searches and pickers independently of custom bindings in text fields", () => {
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      const action = (key: string, shiftKey = false) => {
        const shortcut = shortcutFromEvent({ ...event, ...modifier, key, shiftKey });
        assert.isNotNull(shortcut);
        return resolveKeybind(shortcut, true, []);
      };
      expect(action("f")).toBe("searchChannel");
      expect(action("F", true)).toBe("search");
      expect(action("p")).toBe("pins");
      expect(action("i")).toBe("inbox");
      expect(action("u")).toBe("members");
      expect(action("E", true)).toBe("readTop");
      expect(action("e")).toBe("emoji");
      expect(action("g")).toBe("gif");
      expect(action("s")).toBe("sticker");
      expect(action("U", true)).toBe("upload");
    }
  });

  it("opens a breathing break only on the exact global chord, preserving older assignments", () => {
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      const key = { ...event, ...modifier, key: "„", code: "KeyW", altKey: true, shiftKey: true };
      const shortcut = shortcutFromEvent(key);
      assert.isNotNull(shortcut);
      expect(resolveKeybind(shortcut, true, [])).toBe("breathingBreak");
      expect(isBuiltInShortcut(shortcut, false)).toBe(true);
      const saved: Keybind = { action: "mute", shortcut, enabled: true };
      expect(resolveKeybind(shortcut, false, [saved])).toBe("mute");
      expect(resolveKeybind(shortcut, true, [saved])).toBeUndefined();
      expect(resolveKeybind(shortcut, false, [{ ...saved, enabled: false }])).toBeUndefined();
      expect(shortcutFromEvent({ ...key, isComposing: true })).toBeNull();
      for (const missing of [{ shiftKey: false }, { altKey: false, key: "W" }, { ctrlKey: false, metaKey: false }]) {
        const other = shortcutFromEvent({ ...key, ...missing });
        assert.isNotNull(other);
        expect(resolveKeybind(other, true, [])).toBeUndefined();
      }
    }
  });

  it("keeps the call-start chord on Control and preserves Shift for a silent call", () => {
    const quote = { ...event, key: "'", code: "Quote", ctrlKey: true };
    for (const [shiftKey, key] of [[false, "'"], [true, '"'], [true, "'"]] as const) {
      const shortcut = shortcutFromEvent({ ...quote, key, shiftKey });
      assert.isNotNull(shortcut);
      expect(shortcut).toBe(shiftKey ? "ctrl+shift+'" : "ctrl+'");
      expect(resolveKeybind(shortcut, false, [])).toBe("startCall");
      expect(isBuiltInShortcut(shortcut, false)).toBe(true);
    }
    expect(resolveKeybind("meta+'", false, [])).toBeUndefined();
    expect(resolveKeybind("ctrl+alt+'", false, [])).toBeUndefined();
  });

  it("never answers with an editor submit chord or triggers custom camera capture while typing", () => {
    for (const mod of ["ctrl", "meta"]) {
      expect(resolveKeybind(`${mod}+return`, false, [])).toBe("answerCall");
      expect(resolveKeybind(`${mod}+return`, true, [])).toBeUndefined();
      expect(resolveKeybind(`${mod}+shift+B`, true, [])).toBe("soundboard");
      expect(resolveKeybind(`${mod}+alt+left`, true, [])).toBe("returnToVoice");
    }
    const camera: Keybind = { action: "toggleCamera", shortcut: "F8", enabled: true };
    expect(resolveKeybind("F8", true, [camera])).toBeUndefined();
    expect(resolveKeybind("F8", false, [camera])).toBe("toggleCamera");
  });

  it("reserves both platform modifiers and allows re-recording only the same row", () => {
    const binding: Keybind = { action: "readChannel", enabled: false, shortcut: "F8" };
    expect(isBuiltInShortcut("ctrl+K", false)).toBe(true);
    expect(isBuiltInShortcut("meta+K", false)).toBe(true);
    expect(shortcutInUse("meta+K", [])).toBe(false);
    expect(shortcutInUse("F8", [binding])).toBe(true);
    expect(shortcutInUse("F8", [binding], binding)).toBe(false);
  });

  it("opens the App Directory with both modifiers without taking over Select All", () => {
    const key = { ...event, key: "a", code: "KeyA" };
    const shortcut = shortcutFromEvent({ ...key, metaKey: true, ctrlKey: true });
    assert.isNotNull(shortcut);
    expect(resolveKeybind(shortcut, true, [])).toBe("appDirectory");
    expect(isBuiltInShortcut(shortcut, false)).toBe(true);
    for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
      const select = shortcutFromEvent({ ...key, ...modifier });
      assert.isNotNull(select);
      expect(resolveKeybind(select, true, [])).toBeUndefined();
    }
  });

  it("recognizes shifted key legends and prevents duplicate bindings to alternate shortcuts", () => {
    for (const [key, code, action] of [
      ["?", "Slash", "shortcuts"], ["/", "Slash", "shortcuts"], ["{", "BracketLeft", "previousServer"],
      ["}", "BracketRight", "nextServer"], ["Tab", "Tab", "previousServer"],
    ]) {
      const shortcut = shortcutFromEvent({ ...event, key, code, ctrlKey: true, shiftKey: true });
      assert.isNotNull(shortcut);
      expect(resolveKeybind(shortcut, true, [])).toBe(action);
      expect(isBuiltInShortcut(shortcut, false)).toBe(true);
    }
    expect(resolveKeybind("meta+/", true, [])).toBe("shortcuts");
    expect(resolveKeybind("meta+9", true, [])).toBe("jumpServer");
    expect(resolveKeybind("ctrl+alt+/", false, [])).toBeUndefined();
  });

  it("zooms in editors until another keybind takes the chord, without capturing unrelated modifier combinations", () => {
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      for (const [key, shiftKey, action] of [
        ["=", false, "zoomIn"], ["=", true, "zoomIn"], ["+", false, "zoomIn"], ["+", true, "zoomIn"],
        ["-", false, "zoomOut"], ["0", false, "zoomReset"],
      ] as const) {
        const shortcut = shortcutFromEvent({ ...event, ...modifier, key, shiftKey });
        assert.isNotNull(shortcut);
        expect(isBuiltInShortcut(shortcut, false)).toBe(true);
        expect(resolveKeybind(shortcut, true, [])).toBe(action);
        expect(resolveKeybind(shortcut, false, [{ action: "mute", shortcut, enabled: true }])).toBe("mute");
      }
    }
    for (const shortcut of ["ctrl+meta+0", "meta+shift+0", "ctrl+alt+-", "alt+Plus"]) {
      expect(resolveKeybind(shortcut, false, [])).toBeUndefined();
    }
    expect(shortcutFromEvent({ ...event, key: "=", metaKey: true, isComposing: true })).toBeNull();
  });

  it("distinguishes paging from jumping to unread and marking read", () => {
    const page = (key: string, shiftKey: boolean) => {
      const shortcut = shortcutFromEvent({ ...event, key, code: key, shiftKey });
      assert.isNotNull(shortcut);
      return resolveKeybind(shortcut, true, []);
    };
    expect(page("PageUp", false)).toBe("pageUp");
    expect(page("PageDown", false)).toBe("pageDown");
    expect(page("PageUp", true)).toBe("firstUnread");
    expect(page("PageDown", true)).toBe("readChannel");
  });

  it("distinguishes plain, unread and server navigation without falling back to plain for extra modifiers", () => {
    const down = { ...event, key: "ArrowDown", code: "ArrowDown", altKey: true };
    const action = (mods: Partial<typeof down>) => {
      const shortcut = shortcutFromEvent({ ...down, ...mods });
      assert.isNotNull(shortcut);
      return resolveKeybind(shortcut, false, []);
    };
    expect(action({})).toBe("nextChannel");
    expect(action({ shiftKey: true })).toBe("nextUnread");
    expect(action({ ctrlKey: true })).toBe("nextServer");
    expect(action({ metaKey: true })).toBe("nextServer");
    expect(action({ ctrlKey: true, shiftKey: true })).toBe("nextMention");
    expect(action({ key: "ArrowUp", metaKey: true, shiftKey: true })).toBe("previousMention");
    expect(action({ ctrlKey: true, metaKey: true, shiftKey: true })).toBeUndefined();
  });
});

describe("navigation keys as keybinds", () => {
  it("only counts them alone, and only while an enabled keybind uses them", () => {
    const tab = { ...event, code: "Tab", key: "Tab" };
    expect(navigationShortcut(tab)).toBe("Tab");
    expect(navigationShortcut({ ...tab, shiftKey: true })).toBe("shift+Tab");
    expect(navigationShortcut({ ...tab, ctrlKey: true })).toBeNull();
    expect(navigationShortcut({ ...event, key: "ArrowDown", shiftKey: true })).toBeNull();
    const before = useKeybinds.getState();
    useKeybinds.setState([{ action: "mute", shortcut: "Tab", enabled: false }], true);
    expect(navigationBinding(tab)).toBeUndefined();
    useKeybinds.setState([{ action: "mute", shortcut: "Tab", enabled: true }], true);
    expect(navigationBinding(tab)).toBe("Tab");
    useKeybinds.setState(before, true);
  });
});
