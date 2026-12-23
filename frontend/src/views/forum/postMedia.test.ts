import { afterEach, expect, test, vi } from "vitest";
import { useComposerStore } from "@/views/composer/store";

const shown = vi.hoisted(() => vi.fn());
vi.mock("@/views/composer/uploadErrors", async (original) => ({ ...await original<object>(), openUploadError: shown }));
const problem = () => shown.mock.lastCall?.[0].help;

const draft = "post:42";
const store = useComposerStore.getState;
const photo = new File(["photo"], "photo.png", { type: "image/png" });

function uploads() {
  const files = store().uploads[draft];
  expect.assert(files);
  return files;
}

afterEach(() => {
  vi.restoreAllMocks();
  store().clearUploads(draft);
});

test("a thumbnail consumes a file slot, but replacing one in a full post keeps every regular attachment", () => {
  store().addUploads(draft, Array(9).fill(photo), 10);
  const originals = uploads();
  store().setThumbnail(draft, new File(["first"], "first.JPG"), 10);
  const first = uploads()[0];
  expect(first).toMatchObject({ isThumbnail: true, file: { type: "image/jpeg" } });
  expect(store().addUploads(draft, [photo], 10)).toBe(false);
  expect(problem()).toContain("10 files");

  const revoke = vi.spyOn(URL, "revokeObjectURL");
  store().setThumbnail(draft, photo, 10);
  const [replacement, ...regular] = uploads();
  expect(replacement).toMatchObject({ filename: "photo.png", isThumbnail: true });
  expect(regular).toEqual(originals);
  expect(revoke).toHaveBeenCalledExactlyOnceWith(first.preview);
  store().removeUpload(draft, replacement.id);
  expect(revoke).toHaveBeenLastCalledWith(replacement.preview);
  expect(store().addUploads(draft, [photo], 10)).toBe(true);
  expect(store().setThumbnail(draft, photo, 10)).toBe(false);
  expect(store().uploads[draft]?.some((u) => u.isThumbnail)).toBe(false);
});

test("invalid replacements keep the old thumbnail, its description and its preview", () => {
  store().setThumbnail(draft, photo, 10);
  const { id } = uploads()[0];
  store().updateUpload(draft, id, { description: "sunrise" });
  const original = store().uploads[draft];
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const large = new File(["image"], "large.webp");
  Object.defineProperty(large, "size", { value: 10 * 1024 * 1024 + 1 });
  for (const [file, issue] of [
    [new File(["text"], "not.png", { type: "text/plain" }), /file type/],
    [new File(["image"], "photo.avif", { type: "image/avif" }), /file type/],
    [new File([], "empty.gif"), /empty/],
    [large, /10 MB/],
  ] as const) {
    expect(store().setThumbnail(draft, file, 10)).toBe(false);
    expect(problem()).toMatch(issue);
    expect(store().uploads[draft]).toBe(original);
  }
  expect(revoke).not.toHaveBeenCalled();
});

test("spoilers stay on regular media only, including after a thumbnail rename", () => {
  const image = new File(["photo"], "SPOILER_photo.png");
  store().addUploads(draft, [image], 10);
  store().setThumbnail(draft, image, 10);
  const [cover, regular] = uploads();
  expect(cover.filename).toBe("photo.png");
  store().updateUpload(draft, cover.id, { filename: " SPOILER_SPOILER_morning.png ", description: "sunrise", spoiler: true });
  store().updateUpload(draft, regular.id, { spoiler: true });
  expect(store().uploads[draft]).toMatchObject([
    { filename: "morning.png", description: "sunrise", spoiler: false, isThumbnail: true },
    { filename: "SPOILER_photo.png", spoiler: true },
  ]);
});
