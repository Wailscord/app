import { afterEach, expect, test, vi } from "vitest";
import { HUB_FIXTURE } from "../fixtures/guildSpace";
import { ME } from "../fixtures/users";
import type { MockState } from "../state";
import { mockProfileContent, profileContentRoutes } from "./profileContent";

const filename = "clips/4534/clip.mp4";
const asset = { id: "501", file_id: "502", localId: "local-01", applicationId: HUB_FIXTURE.gameOne,
  url: "https://cdn.discordapp.com/attachments/board/local-01.mp4" };
vi.mock("../clips", () => ({ savedBoardClip: (key: string) => key === filename ? asset : undefined }));
const uploaded = { upload_filename: filename, game_id: asset.applicationId, local_clip_id: asset.localId, title: "Flight" };
const existing = { id: asset.id, file_id: asset.file_id, game_id: asset.applicationId, local_clip_id: asset.localId, title: "Renamed" };
const path = "/users/@me/widgets";
function save(state: MockState, clips: unknown[], id?: string) {
  const method = "PUT";
  const route = profileContentRoutes.find((route) => route.method === method && route.pattern.test(path));
  if (!route) throw new Error("Missing Board route");
  const widgets = [{ id, data: { type: "clips_gallery", clips } }];
  return route.handler({ method, path, body: { widgets }, params: [], query: {} }, state);
}

afterEach(() => vi.unstubAllGlobals());

test("Board PUT consumes a recorded upload, returns the server shape, and preserves its asset after renaming", () => {
  const state = {} as MockState;
  const response = save(state, [uploaded]);
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ widgets: [{ id: expect.any(String), updated_at: expect.any(String), data: { type: "clips_gallery",
    clips: [{ ...existing, title: uploaded.title, video_url: asset.url }] } }] });
  const { widgets } = response.body as { widgets: { id: string }[] };
  const edited = save(state, [existing], widgets[0].id);
  expect(edited.status).toBe(200);
  expect(mockProfileContent(ME.id, state)?.widgets).toEqual([{ id: widgets[0].id, updated_at: expect.any(String), data: {
    type: "clips_gallery", clips: [{ ...existing, video_url: asset.url }],
  } }]);
});

test("forged uploads or mismatched media cannot replace an existing mock Board", () => {
  const state = {} as MockState;
  vi.stubGlobal("location", { search: "?mock&voice=clips&profileContent=board" });
  const original = mockProfileContent(ME.id, state)?.widgets;
  for (const invalid of [[existing], [uploaded, uploaded], [{ ...uploaded, id: existing.id }], [{ ...uploaded, game_id: HUB_FIXTURE.gameTwo }],
    [{ ...uploaded, local_clip_id: "foreign" }], [{ ...uploaded, upload_filename: "clips/not-recorded.mp4" }],
    [{ ...uploaded, video_url: "blob:private" }]]) {
    expect(save(state, invalid).status).toBe(400);
    expect(mockProfileContent(ME.id, state)?.widgets).toEqual(original);
  }
  vi.stubGlobal("location", { search: "?mock&voice=clips&profileContent=board-error" });
  expect(save(state, [uploaded]).status).toBe(503);
  expect(mockProfileContent(ME.id, state)?.widgets).toEqual(original);
});
