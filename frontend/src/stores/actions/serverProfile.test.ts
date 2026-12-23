import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { privatePanelSession } from "./privatePanelSession";
import { loadServerProfile, saveServerProfile, serverTopGames } from "./serverProfile";
import { profileChanged, profileDraft } from "./serverProfileData";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const id = "123456789012345678";
const profile = { id, name: "Garden", icon_hash: null, custom_banner_hash: null, visibility: 2, brand_color_primary: null,
  description: "", traits: [], game_application_ids: [], features: [], tag: "GDN", badge_hash: "badge" };
const draft = { ...profileDraft(profile), name: "Garden Club" };
function ready() {
  emit("READY", { user: ME, session_id: "desktop", auth_session_id_hash: "session", guilds: [{ id, owner_id: ME.id,
    name: profile.name, icon: null, description: "", features: [], roles: [], members: [{ user_id: ME.id, roles: [] }] }] });
}

beforeEach(() => {
  ready();
  service.request.mockReset().mockResolvedValue({ status: 200, body: profile });
});
afterEach(() => emit("LOGOUT", {}));

test("a moderator can read a profile but loses write authority even while editing", async () => {
  const session = privatePanelSession(() => true);
  emit("GUILD_UPDATE", { id, owner_id: "123" });
  const read = await loadServerProfile(session, id);
  await expect(saveServerProfile(session, read, draft)).rejects.toThrow();
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET"]);
});

test("a draft with uploaded art cannot cross a gateway replacement or a closed panel", async () => {
  const session = privatePanelSession(() => true);
  const upload = { ...draft, icon: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" };
  ready();
  await expect(saveServerProfile(session, profile, upload)).rejects.toMatchObject({ name: "AbortError" });
  await expect(saveServerProfile(privatePanelSession(() => false), profile, upload)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).not.toHaveBeenCalled();
});

test("failed and wrong-server responses keep a retryable draft, and retry accepts the normalized response", async () => {
  const session = privatePanelSession(() => true);
  const saved = { ...profile, name: "Garden club", online_count: 4 };
  service.request.mockResolvedValueOnce({ status: 400, body: { code: 50035 } })
    .mockResolvedValueOnce({ status: 200, body: { ...saved, id: "456" } }).mockResolvedValueOnce({ status: 200, body: saved });
  await expect(saveServerProfile(session, profile, draft)).rejects.toThrow();
  await expect(saveServerProfile(session, profile, draft)).rejects.toThrow();
  expect(profileChanged(profileDraft(profile), draft)).toBe(true);
  expect(getGuild(id)?.name).toBe("Garden");
  expect(await saveServerProfile(session, profile, draft)).toEqual(saved);
  expect(getGuild(id)?.name).toBe("Garden club");
  expect(service.request.mock.calls[2]).toEqual(["PATCH", `/guilds/${id}/profile`, null, {
    name: "Garden Club", visibility: 2, description: "", icon: null, custom_banner: null, brand_color_primary: null,
    traits: [], game_application_ids: [],
  }]);
});

test("a delayed save never rolls back a newer guild update", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { ...profile, name: draft.name } });
  const pending = saveServerProfile(privatePanelSession(() => true), profile, draft);
  emit("GUILD_UPDATE", { id, name: "Newer edit" });
  await pending;
  expect(getGuild(id)?.name).toBe("Newer edit");
});

test("top games list uses score order, removes duplicates and rejects malformed IDs", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { top_games: [
    { game_application_id: "11", activity_score: 2 }, { game_application_id: "12", activity_score: 5 },
    { game_application_id: "12", activity_score: 1 }, { game_application_id: "../13", activity_score: 9 },
  ] } });
  expect(await serverTopGames(privatePanelSession(() => true), id)).toEqual(["12", "11"]);
});
