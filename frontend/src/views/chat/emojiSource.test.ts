import { afterEach, expect, test, vi } from "vitest";
import { DiscordService } from "@/platform/native";
import { ME } from "@/platform/mock/fixtures/users";
import { emit } from "@/stores/dispatcher";
import { lookupEmojiSource, readEmojiSource } from "./emojiSource";

const pack = { id: "302", name: "Animals", preview_emojis: [{ id: "301", name: "cat", animated: true }] };

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  emit("LOGOUT", null);
});

test("a source may identify a pack without granting a View Set target", () => {
  expect(readEmojiSource({ type: "PACK", pack: null })).toEqual({ type: "PACK", pack: null });
  for (const id of ["", "0", "../123", "18446744073709551616", 123]) {
    expect(readEmojiSource({ type: "PACK", pack: { ...pack, id } })).toBeNull();
  }
  expect(readEmojiSource({ type: "PACK", pack: { ...pack, available: false } })).toBeNull();
  expect(readEmojiSource({ type: "OTHER", pack })).toBeNull();
  expect(readEmojiSource({ type: "APPLICATION", application: { id: "401", name: "Weather" }, pack }))
    .toEqual({ type: "APPLICATION", name: "Weather" });
});

test("source previews exclude forged asset paths and duplicate or disabled emoji", () => {
  const preview_emojis = [null, { id: "123/../456", name: "bad" }, ...pack.preview_emojis,
    { id: "301", name: "duplicate" }, { id: "303", name: "unavailable", available: false }];
  expect(readEmojiSource({ type: "PACK", pack: { ...pack, preview_emojis } }))
    .toMatchObject({ pack: { previews: pack.preview_emojis } });
  const guild = { id: "304", name: "Server", icon: "../icons/1", emojis: preview_emojis };
  expect(readEmojiSource({ type: "GUILD", guild })).toMatchObject({ icon: undefined, previews: [] });
});

test("invalid emoji and a joined private server never require a source lookup", () => {
  emit("READY", { user: ME, guilds: [{ id: "201", name: "Local", emojis: [{ id: "301", name: "cat" }] }] });
  const request = vi.spyOn(DiscordService, "request").mockResolvedValue({ status: 404, body: null });
  const receive = vi.fn();
  lookupEmojiSource("../../users/@me", receive);
  lookupEmojiSource("18446744073709551616", receive);
  lookupEmojiSource("301", receive);
  expect(request).not.toHaveBeenCalled();
  expect(receive.mock.calls).toEqual([[expect.objectContaining({ type: "GUILD", name: "Local" })]]);
});

test("a dismissed source and a timed out source cannot reveal a late pack", async () => {
  vi.useFakeTimers();
  const response = new Promise<{ status: number; body: unknown }>((resolve) => {
    setTimeout(() => resolve({ status: 200, body: { type: "PACK", pack } }), 5010);
  });
  vi.spyOn(DiscordService, "request").mockReturnValue(response);
  const dismissed = vi.fn(), expired = vi.fn();
  const close = lookupEmojiSource("301", dismissed);
  lookupEmojiSource("302", expired);
  close?.();
  await vi.advanceTimersByTimeAsync(4999);
  expect(expired).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(expired.mock.calls).toEqual([[null]]);
  await vi.advanceTimersByTimeAsync(10);
  expect(dismissed).not.toHaveBeenCalled();
  expect(expired.mock.calls).toEqual([[null]]);
});
