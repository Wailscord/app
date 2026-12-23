import { expect, test, vi } from "vitest";
import { composer } from "@/extensions/composer";
import { useComposerStore } from "./store";

const alert = vi.hoisted(() => vi.fn());
vi.mock("./uploadErrors", () => ({ openUploadError: alert }));
vi.mock("@/platform/native", async (original) => ({ ...await original<object>(), DiscordService: {}, proxied: (url: string) => url }));

const names = () => useComposerStore.getState().uploads["1"]?.map(({ filename }) => filename);

test("an extension exchanges a waiting file and keeps its place, text and spoiler", () => {
  const store = useComposerStore.getState();
  const first = new File(["a"], "a.png", { type: "image/png" }), second = new File(["b"], "b.txt");
  store.addUploads("1", [first, second]);
  const [{ id }] = useComposerStore.getState().uploads["1"] ?? [];
  store.updateUpload("1", id, { description: "a cat", spoiler: true });
  const next = new File(["gif"], "a.gif", { type: "image/gif" });
  expect(composer.replaceFile("1", first, next)).toBe(true);
  expect(names()).toEqual(["a.gif", "b.txt"]);
  expect(useComposerStore.getState().uploads["1"]?.[0]).toMatchObject({ file: next, description: "a cat", spoiler: true });
  expect(composer.replaceFile("1", first, next)).toBe(false);
});

test("a replacement over the limit leaves the old file", () => {
  const file = useComposerStore.getState().uploads["1"]?.[1].file;
  const large = new File(["x"], "large.bin");
  Object.defineProperty(large, "size", { value: 600 * 1024 * 1024 });
  expect(file && composer.replaceFile("1", file, large)).toBe(false);
  expect(alert).toHaveBeenCalledOnce();
  expect(names()).toEqual(["a.gif", "b.txt"]);
});
