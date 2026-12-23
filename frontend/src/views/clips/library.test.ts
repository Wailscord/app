import { afterEach, assert, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { setStreamerMode } from "@/views/settings/streamerMode";
import { useClipSettings } from "./clipSettings";
import { clipSession, markGallerySeen, moveClipGallery, recordSavedClip, toggleClipFavorite, type LocalClip } from "./library";

const service = vi.hoisted(() => ({ localClips: vi.fn(), chooseClipFolder: vi.fn(), resetClipFolder: vi.fn(), deleteLocalClip: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service }));

function login(account: string) {
  emit("READY", { user: { id: account }, guilds: [], auth_session_id_hash: "identity", session_id: "gateway" });
  const owner = clipSession();
  assert.isDefined(owner);
  return owner;
}

afterEach(() => {
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
});

test("a hidden or replaced gallery cannot acknowledge another session's new clips", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const clip = { id: "first", applicationName: "Private game", createdAt: 1740000000000, durationMs: 2000, size: 7200 };
  const previous = login("1");
  recordSavedClip(clip);
  recordSavedClip({ ...clip, id: "second" });
  markGallerySeen(previous, "second");
  expect(storage.get("ClipsStore:1")).toContain("first");
  expect(storage.get("ClipsStore:1")).not.toContain("second");
  expect(storage.get("ClipsStore:1")).not.toContain(clip.applicationName);

  const other = login("2");
  recordSavedClip({ ...clip, id: "other" });
  markGallerySeen(previous);
  expect(storage.get("ClipsStore:2")).toContain("other");
  markGallerySeen(other);
  expect(storage.get("ClipsStore:2")).not.toContain("other");

  const current = login("1");
  markGallerySeen(previous);
  setStreamerMode({ enabled: true });
  markGallerySeen(current);
  expect(storage.get("ClipsStore:1")).toContain("first");
  setStreamerMode({ enabled: false });
  markGallerySeen(current);
  expect(storage.get("ClipsStore:1")).not.toContain("first");
});

test("a favorite survives a missing disk, and clips found in a folder never expire", async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const old = (id: string): LocalClip => ({ id, createdAt: 1, durationMs: 2000, size: 7200 });
  const owner = login("1");
  service.chooseClipFolder.mockResolvedValue({ folder: "/Volumes/Disk", chosen: true, missing: false });
  service.deleteLocalClip.mockResolvedValue(undefined);
  const move = async (files: LocalClip[]) => {
    service.localClips.mockResolvedValue(files);
    await moveClipGallery(owner, false);
    await new Promise((resolve) => { setTimeout(resolve); });
  };
  await move([]);
  const star = old("star");
  recordSavedClip(star);
  recordSavedClip(old("plain"));
  toggleClipFavorite([star]);
  await move([]);
  expect(storage.get("ClipsStore:1")).toContain('"favorites":["star"]');

  useClipSettings.setState({ autoDeleteEnabled: true, autoDeleteScope: "all", autoDeleteAfterDays: 1 });
  await move([old("star"), old("plain")]);
  expect(service.deleteLocalClip).not.toHaveBeenCalled();
  recordSavedClip(old("later"));
  await move([old("star"), old("plain"), old("later")]);
  expect(service.deleteLocalClip.mock.calls.map((call) => call[2])).toEqual(["later"]);
});
