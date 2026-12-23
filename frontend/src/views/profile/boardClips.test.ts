import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ApplicationRecord, GameRecord } from "@/discord/games";
import { emit } from "@/stores";
import type { UserProfile } from "@/stores/actions/misc";
import type { LocalClip } from "@/views/clips/library";
import { boardChoices } from "./boardChoicesData";
import { availableBoardClips, boardClipChoices, boardClipGame, suggestedBoardClips } from "./boardClipChoices";
import { prepareBoardClip } from "./boardClipUpload";
import { boardChanged, boardSubmission, canSaveBoard, readBoard, settleBoardUpload } from "./boardDraft";
import { saveBoard } from "./boardEditor";
import type { BoardClip, BoardClipUpload, ProfileWidget } from "./contentTypes";
import { useProfileStore } from "./profileStore";

const { request, lookup, upload } = vi.hoisted(() => ({ request: vi.fn(), lookup: vi.fn(), upload: vi.fn() }));
vi.mock("@/views/clips/library", () => ({ uploadBoardClip: upload }));
vi.mock("@/views/guildSpace/widgets/actions", () => ({ fetchWidgetGames: lookup }));
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (url: string) => url }));
const user = { id: "1", username: "local", discriminator: "0", avatar: null, global_name: null, premium_type: 2 };
const game = { id: "1400000000000000250", name: "Pixel Foundry" };
const application = { ...game, type: 5 };
const recording: LocalClip = { id: "8e21f590-4e8d-4c70-8b3c-3fc5fa5ffcbc", createdAt: 1740000000000, durationMs: 30000, size: 7200, applicationId: game.id };
const uploading: BoardClipUpload = { game_id: game.id, local_clip_id: recording.id, title: "Flight" };
const filename = "clips/14570786263/clip.mp4";
const uploaded = { ...uploading, upload_filename: filename };
const existing = { id: "21", file_id: "22", title: "Old", game_id: game.id, local_clip_id: "old" };
const saved = { ...uploading, id: "31", file_id: "32", video_url: "https://cdn.discordapp.com/attachments/board/clip.mp4" };
const favorite: ProfileWidget = { id: "13", data: { type: "favorite_games", games: [{ game_id: game.id, comment: "Still playing" }] } };
const profile: UserProfile = { user, widgets: [favorite] };
function gallery(clips: BoardClip[], id = "draft:clips_gallery"): ProfileWidget {
  return { id, data: { type: "clips_gallery", clips } };
}
function ready(person = user) {
  emit("READY", { user: person, session_id: `gateway-${person.id}`, users: [], guilds: [], relationships: [] });
  useProfileStore.getState().profiles.set(`${person.id}:`, { type: "modal", profile: person === user ? profile : { ...profile, user: person } });
}

beforeEach(() => ready());
afterEach(() => { emit("LOGOUT", null); request.mockReset(); lookup.mockReset(); upload.mockReset(); });

test("only an eligible new showcase occupies an available interest slot", () => {
  expect(boardChoices([], []).interests).not.toContain("clips_gallery");
  expect(boardChoices([], [], true).suggestions[0]).toBe("clips_gallery");
  expect(boardChoices([gallery([])], [], true).interests).not.toContain("clips_gallery");
  const apps = Array.from({ length: 10 }, (_, i): ProfileWidget => ({ id: String(30 + i), data: { type: "application", application_id: String(50 + i) } }));
  expect(boardChoices(apps, [], true).interests).not.toContain("clips_gallery");
  expect(canSaveBoard([...apps, gallery([uploaded])])).toBe(false);
  expect(readBoard(undefined)).toEqual([]);
  for (const data of [{ type: "clips_gallery" }, { type: "clips_gallery", clips: [] }]) {
    const widgets = readBoard([{ id: "25", data }]);
    expect(widgets).toEqual([gallery([], "25")]);
    expect(boardChanged(widgets ?? [], [gallery([], "25")])).toBe(false);
    expect(boardSubmission(widgets ?? [])).toEqual([]);
  }
  expect(readBoard([{ id: "25", data: { type: "clips_gallery", clips: "bad" } }])).toBeUndefined();
});

test("a recording needs its exact, unrestricted application and resolved game before it can be offered", () => {
  const resolved = { application, game };
  const deny = "484425151631589378";
  const linked: ApplicationRecord = { id: "10", name: "Official", linked_games: [{ id: game.id, application }] };
  expect(boardClipGame(linked.id, { application: linked, game })).toBe(game);
  expect(boardClipGame(game.id)).toBeUndefined();
  expect(boardClipGame(game.id, { application })).toBeUndefined();
  expect(boardClipGame("10", resolved)).toBeUndefined();
  expect(boardClipGame(game.id, { application, game: { ...game, id: "10" } })).toBeUndefined();
  expect(boardClipGame(deny, { application: { ...linked, id: deny }, game })).toBeUndefined();
  const classifications: NonNullable<GameRecord["content_classification"]>[] = [
    { discord_classifications: "16" }, { discord_classifications: "abc" }, { developer_age_restricted: true },
    { agency_ratings: { esrb: { rating: 5 } } }, { agency_ratings: { igdb: { themes: [21] } } },
  ];
  for (const content_classification of classifications) {
    expect(boardClipGame(game.id, { application: { ...application, content_classification }, game })).toBeUndefined();
    expect(boardClipGame(game.id, { application, game: { ...game, content_classification } })).toBeUndefined();
  }
  const invalid = [{ size: 0 }, { durationMs: 0 }, { durationMs: 30001 }, { createdAt: NaN }, { id: "file:///clip.mp4" },
    { applicationId: "0" }, { applicationId: undefined }];
  const choices = boardClipChoices(invalid.map((row) => ({ ...recording, ...row })), new Map([[game.id, resolved]]));
  expect([...choices.values()]).toEqual([]);
});

test("a fresh Board lookup blocks upload on reclassification, a missing game or a mismatched application", async () => {
  const choice = { game, clip: { ...recording, applicationId: application.id } };
  const signal = new AbortController().signal;
  for (const resolved of [undefined, { application }, { application: { ...application, id: "999" }, game },
    { application, game: { ...game, content_classification: { developer_age_restricted: true } } }]) {
    lookup.mockResolvedValueOnce(new Map([[application.id, resolved]]));
    await expect(prepareBoardClip(choice, signal, () => true)).rejects.toThrow();
  }
  expect(upload).not.toHaveBeenCalled();
  lookup.mockResolvedValue(new Map([[application.id, { application, game }]]));
  upload.mockResolvedValueOnce("blob:private").mockResolvedValueOnce(filename);
  await expect(prepareBoardClip(choice, signal, () => true)).rejects.toThrow();
  await expect(prepareBoardClip(choice, signal, () => true)).resolves.toBe(filename);
  expect(upload).toHaveBeenLastCalledWith(choice.clip, signal);
});

test("canceling while resolving a game or switching owners while uploading discards late results", async () => {
  const choice = { game, clip: { ...recording, applicationId: application.id } };
  const controller = new AbortController();
  lookup.mockResolvedValue(new Map([[application.id, { application, game }]]));
  const canceled = prepareBoardClip(choice, controller.signal, () => true);
  controller.abort();
  await expect(canceled).rejects.toMatchObject({ name: "AbortError" });
  expect(upload).not.toHaveBeenCalled();
  let active = true;
  upload.mockImplementationOnce(() => { active = false; return Promise.resolve(filename); });
  await expect(prepareBoardClip(choice, new AbortController().signal, () => active)).resolves.toBeUndefined();
  expect(upload).toHaveBeenCalledTimes(1);
});

test("suggestions favor starred and newer clips, excluding every saved, pending or uploading local ID", () => {
  const clips = ["old", recording.id, "recent", "older", "starred", "oldest"].map((id, i) => ({
    ...recording, id, createdAt: recording.createdAt - i, isFavorite: id === "starred",
  }));
  const choices = boardClipChoices(clips, new Map([[game.id, { application, game }]]));
  for (const local of [saved, uploading, uploaded]) {
    const available = availableBoardClips(choices, [existing, local]);
    expect(available.map(({ clip }) => clip.id)).toEqual(["recent", "older", "starred", "oldest"]);
    expect(suggestedBoardClips(available).map(({ clip }) => clip.id)).toEqual(["starred", "recent", "older"]);
  }
  const full = [existing, uploaded, { id: "51", file_id: "52" }, { id: "53", file_id: "54" }];
  expect(availableBoardClips(choices, full)).toEqual([]);
  expect(canSaveBoard([gallery(full)])).toBe(true);
  const overflow = [gallery([...full, { id: "55", file_id: "56" }])];
  expect(canSaveBoard(overflow)).toBe(false);
  expect(() => boardSubmission(overflow)).toThrow();
  expect(canSaveBoard([gallery([saved, uploaded])])).toBe(false);
  expect(canSaveBoard([gallery([uploaded, { ...uploaded, local_clip_id: "other" }])])).toBe(false);
  expect(availableBoardClips(choices, [existing])[0].clip.id).toBe(recording.id);
});

test("a finished upload patches only its own row, never restoring removed widgets, canceled clips or replaced attempts", () => {
  const other = { ...uploading, local_clip_id: "other" };
  const draft = [favorite, gallery([other, existing, uploading])];
  expect(canSaveBoard(draft)).toBe(false);
  expect(() => boardSubmission(draft)).toThrow();
  const updated = settleBoardUpload(draft, uploading, filename);
  expect(updated).toEqual([favorite, gallery([other, existing, uploaded])]);
  const canceled = settleBoardUpload(updated, other);
  expect(canceled).toEqual([favorite, gallery([existing, uploaded])]);
  expect(canSaveBoard(canceled)).toBe(true);
  expect(settleBoardUpload(canceled, other, "late.mp4")).toBe(canceled);
  const retry = [gallery([{ ...other }])];
  expect(settleBoardUpload(retry, other, "late.mp4")).toBe(retry);
  expect(settleBoardUpload([favorite], uploading, filename)).toEqual([favorite]);
});

test("submitted clips contain only the appropriate saved or upload fields and never local media", () => {
  const withMedia = { ...uploaded, video_url: "blob:private", thumbnail_url: "data:image/png;base64,private", clip_events_timeline: [1] };
  const edited = { ...existing, title: "Replayed", clip_events_timeline: [{ at: 5 }] };
  expect(boardSubmission([gallery([withMedia, { ...edited, video_url: "signed" }], "30")])).toEqual([
    { id: "30", data: { type: "clips_gallery", clips: [uploaded, edited] } },
  ]);
  for (const invalid of ["", "file:///tmp/x", "https://example.invalid/x", "../local", "blob:media"]) {
    const draft = [gallery([{ ...uploaded, upload_filename: invalid }])];
    expect(canSaveBoard(draft)).toBe(false);
    expect(() => boardSubmission(draft)).toThrow();
  }
  expect(readBoard([gallery([uploaded], "30")])).toBeUndefined();
  expect(readBoard([gallery([{ ...saved, upload_filename: filename }], "30")])).toBeUndefined();
  expect(boardChanged([gallery([saved], "30")], [gallery([uploaded])])).toBe(true);
  expect(boardChanged([gallery([saved], "30")], [gallery([uploaded])], true)).toBe(false);
  expect(boardChanged([gallery([saved], "30")], [gallery([{ ...saved, file_id: "33" }], "30")], true)).toBe(true);
  expect(boardChanged([gallery([saved], "30")], [gallery([{ ...saved, id: "33" }], "30")], true)).toBe(true);
});

test("existing clips may be renamed but unpublished IDs and replaced files cannot be sent as saved clips", async () => {
  const base = { ...profile, widgets: [gallery([existing], "25")] };
  useProfileStore.getState().profiles.set("1:", { type: "modal", profile: base });
  for (const invalid of [saved, { ...existing, file_id: saved.file_id }, { ...existing, local_clip_id: saved.local_clip_id }]) {
    await expect(saveBoard(base, [gallery([invalid], "25")])).rejects.toThrow();
  }
  expect(request).not.toHaveBeenCalled();
  const renamed = [gallery([{ ...existing, title: "Flight" }], "25")];
  request.mockResolvedValueOnce({ status: 200, body: { widgets: renamed } });
  await saveBoard(base, renamed);
  expect(useProfileStore.getState().profiles.get("1:")?.profile?.widgets).toEqual(renamed);
});

test("Save waits for assigned IDs and matching application, local ID, title and full Board before replacing the profile", async () => {
  const draft = [gallery([uploaded]), favorite];
  for (const clip of [uploaded, { ...saved, id: "" }, { ...saved, file_id: "" }, { ...saved, game_id: "61" },
    { ...saved, local_clip_id: "other" }, { ...saved, title: "Different" }]) {
    request.mockResolvedValueOnce({ status: 200, body: { widgets: [gallery([clip], "30"), favorite] } });
    await expect(saveBoard(profile, draft)).rejects.toThrow();
    expect(useProfileStore.getState().profiles.get("1:")?.profile).toBe(profile);
  }
  request.mockResolvedValueOnce({ status: 503, body: {} });
  await expect(saveBoard(profile, draft)).rejects.toThrow();
  expect(useProfileStore.getState().profiles.get("1:")?.profile).toBe(profile);
  const confirmed = [gallery([saved], "30"), favorite];
  request.mockResolvedValueOnce({ status: 200, body: { widgets: confirmed } });
  await saveBoard(profile, draft);
  expect(request.mock.calls.at(-1)).toEqual(["PUT", "/users/@me/widgets", null, { widgets: [{ data: { type: "clips_gallery", clips: [uploaded] } }, favorite] }]);
  expect(useProfileStore.getState().profiles.get("1:")?.profile?.widgets).toEqual(confirmed);
});

test("replacement accounts and a lost subscription cannot publish a pending upload", async () => {
  const draft = [gallery([uploaded]), favorite];
  request.mockResolvedValueOnce({ status: 200, body: { widgets: [gallery([saved], "30"), favorite] } });
  const writing = saveBoard(profile, draft);
  ready({ ...user, id: "2" });
  await expect(writing).rejects.toMatchObject({ name: "AbortError" });
  expect(useProfileStore.getState().profiles.get("2:")?.profile?.widgets).toEqual([favorite]);
  ready();
  emit("USER_UPDATE", { ...user, premium_type: 0 });
  await expect(saveBoard(profile, draft)).rejects.toMatchObject({ name: "AbortError" });
  expect(request).toHaveBeenCalledTimes(1);
});
