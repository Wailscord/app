import { describe, expect, it } from "vitest";
import { messageKey } from "./keyboard";

const key = (key: string, modifiers: Partial<Parameters<typeof messageKey>[0]> = {}) => messageKey({
  key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
  repeat: false, isComposing: false, getModifierState: () => false, ...modifiers,
});

describe("focused message keys", () => {
  it("leaves shell navigation, search, pins and page scrolling alone", () => {
    expect(key("ArrowUp", { altKey: true })).toBeUndefined();
    expect(key("ArrowDown", { shiftKey: true })).toBeUndefined();
    expect(key("PageUp")).toBeUndefined();
    expect(key("PageDown", { shiftKey: true })).toBeUndefined();
    expect(key("F10", { shiftKey: true })).toBeUndefined();
    expect(key("Escape", { shiftKey: true })).toBeUndefined();
    expect(key("f", { metaKey: true })).toBeUndefined();
    expect(key("p", { ctrlKey: true })).toBeUndefined();
  });

  it("accepts a typed plus with or without Shift but not zoom, AltGr or equals", () => {
    expect(key("+")).toBe("Plus");
    expect(key("+", { shiftKey: true })).toBe("Plus");
    expect(key("+", { ctrlKey: true })).toBeUndefined();
    expect(key("+", { getModifierState: (name) => name === "AltGraph" })).toBeUndefined();
    expect(key("=")).toBeUndefined();
  });

  it("accepts Shift+R for a silent reply and Shift+P to skip the pin dialog but leaves reload and other modified keys alone", () => {
    expect(key("r")).toBe("R");
    expect(key("R", { shiftKey: true })).toBe("R");
    expect(key("R", { shiftKey: true, metaKey: true })).toBeUndefined();
    expect(key("r", { shiftKey: true, ctrlKey: true })).toBeUndefined();
    expect(key("r", { shiftKey: true, altKey: true })).toBeUndefined();
    expect(key("p", { shiftKey: true })).toBe("P");
    expect(key("e", { shiftKey: true })).toBeUndefined();
  });

  it("requires exact copy and mark-unread modifiers", () => {
    expect(key("c", { ctrlKey: true })).toBe("mod+C");
    expect(key("C", { metaKey: true })).toBe("mod+C");
    expect(key("c", { ctrlKey: true, metaKey: true })).toBeUndefined();
    expect(key("c", { metaKey: true, shiftKey: true })).toBeUndefined();
    expect(key("c")).toBeUndefined();
    expect(key("Enter", { altKey: true })).toBe("alt+return");
    expect(key("Enter", { altKey: true, shiftKey: true })).toBeUndefined();
  });

  it("never turns repeats, IME events or Shift+Backspace into message actions", () => {
    for (const name of ["Backspace", "ArrowDown", "Escape", "e", "p", "r"]) {
      expect(key(name, { repeat: true })).toBeUndefined();
      expect(key(name, { isComposing: true })).toBeUndefined();
    }
    expect(key("Backspace", { shiftKey: true })).toBeUndefined();
    expect(key("Backspace")).toBe("Backspace");
  });
});
