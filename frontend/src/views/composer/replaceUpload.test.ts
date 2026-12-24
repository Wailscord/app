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

test("a renamed file stays in the tray of a new thread, whose server allows more than the standard limit", () => {
  const large = (name: string) => Object.defineProperty(new File(["x"], name), "size", { value: 60 * 1024 * 1024 });
  const file = large("holiday.mp4"), tray = "new-thread:1";
  expect(useComposerStore.getState().addUploads(tray, [file], 100)).toBe(true);
  expect(composer.replaceFile(tray, file, large("a1b2c3d.mp4"))).toBe(true);
  expect(useComposerStore.getState().uploads[tray]?.map(({ filename }) => filename)).toEqual(["a1b2c3d.mp4"]);
  expect(alert).not.toHaveBeenCalled();
});

test("a name the user typed survives an exchange and gets the new ending", () => {
  const store = useComposerStore.getState(), file = new File(["a"], "holiday.png", { type: "image/png" });
  store.addUploads("2", [file]);
  const [{ id }] = useComposerStore.getState().uploads["2"] ?? [];
  store.updateUpload("2", id, { filename: "cute.png" });
  expect(composer.replaceFile("2", file, new File(["b"], "x7f.gif", { type: "image/gif" }))).toBe(true);
  expect(useComposerStore.getState().uploads["2"]?.[0]).toMatchObject({ id, filename: "cute.gif" });
});

test("the thumbnail of a post never becomes a spoiler", () => {
  const file = new File(["a"], "SPOILER_cover.png", { type: "image/png" });
  useComposerStore.getState().setThumbnail("post", file, 20);
  expect(composer.replaceFile("post", file, new File(["a"], "SPOILER_x7f.png", { type: "image/png" }))).toBe(true);
  expect(useComposerStore.getState().uploads.post?.[0]).toMatchObject({ filename: "x7f.png", isThumbnail: true });
});

test("a file that is being sent stays as it is", () => {
  const file = new File(["a"], "a.png", { type: "image/png" });
  useComposerStore.getState().addUploads("3", [file]);
  const files = useComposerStore.getState().uploads["3"] ?? [];
  const job = { files } as unknown as ReturnType<typeof useComposerStore.getState>["uploading"][string];
  useComposerStore.setState({ uploading: { 3: job } });
  expect(composer.replaceFile("3", file, new File(["a"], "b.png", { type: "image/png" }))).toBe(false);
  expect(useComposerStore.getState().uploading["3"]).toBe(job);
  expect(useComposerStore.getState().uploads["3"]).toBe(files);
});

test("a replacement over the limit leaves the old file", () => {
  const file = useComposerStore.getState().uploads["1"]?.[1].file;
  const large = new File(["x"], "large.bin");
  Object.defineProperty(large, "size", { value: 600 * 1024 * 1024 });
  expect(file && composer.replaceFile("1", file, large)).toBe(false);
  expect(alert).toHaveBeenCalledOnce();
  expect(names()).toEqual(["a.gif", "b.txt"]);
});
