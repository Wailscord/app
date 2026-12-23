import { expect, test } from "vitest";
import { emit } from "@/stores/dispatcher";
import { murmurhash3 } from "@/utils/murmurhash";
import { fileLimitMB, fileSelectionError, withImageType } from "./files";

test("adding a batch cannot silently drop files past the tray limit", () => {
  expect(fileSelectionError([{ size: 12 }, { size: 17 }], 9, 10)).toMatch(/10/);
  expect(fileSelectionError([{ size: 12 }], 9, 10)).toBeNull();
});

test("checks every file against the larger account or server limit", () => {
  const file = { size: 100 * 1024 * 1024 };
  expect(fileSelectionError([file], 0, fileLimitMB(3, { premium_tier: 3, features: [] }))).toBeNull();
  expect(fileSelectionError([file], 0, fileLimitMB(2))).toBeNull();
  expect(fileSelectionError([file], 0, fileLimitMB(0, { features: ["MAX_FILE_SIZE_100_MB"] }))).toBeNull();
  expect(fileSelectionError([{ size: 20 << 20 }], 0, fileLimitMB(0))).toBeNull();
  expect(fileSelectionError([{ size: 1 }, { size: (20 << 20) + 1 }], 0, fileLimitMB(0))).toMatch(/20 MB/);
  expect(fileSelectionError([{ size: 0 }], 0, 10)).toMatch(/empty/);
});

test("Basic gets 100 MB only in the user treatment and the message limit includes already staged uploads", () => {
  const login = (flags: number) => emit("READY", { user: { id: "9" }, guilds: [], apex_experiments: {
    assignments: { 1: { 9: { assignments: [[murmurhash3("2026-11-eclair"), 1, flags]] } } },
  } });
  try {
    login(8);
    expect(fileSelectionError([{ size: 100 << 20 }], 0, fileLimitMB(3))).toMatch(/50 MB/);
    login(0);
    expect(fileSelectionError([{ size: 100 << 20 }], 0, fileLimitMB(1))).toMatch(/50 MB/);
    expect(fileSelectionError([{ size: 100 << 20 }], 4, fileLimitMB(3), 400 << 20)).toBeNull();
    expect(fileSelectionError([{ size: 1 }, { size: 100 << 20 }], 4, fileLimitMB(3), 400 << 20)).toMatch(/500 MB/);
  } finally { emit("LOGOUT", null); }
});

test("1 GB treatment lifts the aggregate ceiling separately from a Nitro member's single-file limit", () => {
  const login = (name: string, flags = 0) => emit("READY", { user: { id: "9" }, guilds: [], apex_experiments: {
    assignments: { 1: { 9: { assignments: [[murmurhash3(name), 1, flags]] } } },
  } });
  const large = "2026-09-nitro-file-upload-rollout";
  const check = (size: number, tier = 2, prior = 0) => fileSelectionError([{ size }], prior ? 1 : 0, fileLimitMB(tier), prior);
  try {
    login("2026-09-non-nitro-file-upload-marketing");
    expect(check(1 << 30)).toMatch(/500 MB/);
    login(large, 8);
    expect(check((500 << 20) + 1)).toMatch(/500 MB/);
    login(large);
    expect(check(1 << 30)).toBeNull();
    expect(check((1 << 30) + 1)).toMatch(/max file size is 1 GB/i);
    expect(check(500 << 20, 2, 524 << 20)).toBeNull();
    expect(check(500 << 20, 2, (524 << 20) + 1)).toMatch(/Total message size/);
    expect(check(51 << 20, 3)).toMatch(/50 MB/);
    expect(check(21 << 20, 0)).toMatch(/20 MB/);
    expect(fileSelectionError(Array(6).fill({ size: 100 << 20 }), 0, fileLimitMB(0, { features: ["MAX_FILE_SIZE_100_MB"] }))).toBeNull();
  } finally { emit("LOGOUT", null); }
});

test("an image picked without a MIME type still previews and uploads with its original bytes", async () => {
  const untyped = new File([new Uint8Array([0xff, 0xd8])], "photo.JPG");
  const image = withImageType(untyped);
  expect(image.type).toBe("image/jpeg");
  expect(await image.arrayBuffer()).toEqual(await untyped.arrayBuffer());
  const other = new File([], "photo.jpg", { type: "text/plain" });
  expect(withImageType(other)).toBe(other);
});
