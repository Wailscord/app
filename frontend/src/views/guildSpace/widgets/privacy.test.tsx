import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { GameButton, WidgetIdentity } from "./gameViews";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, proxied: (value: string) => value, errorText: (error: unknown) => String(error) }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: vi.fn() } }));
vi.mock("@/stores", async (importOriginal) => {
  const stores = await importOriginal<typeof import("@/stores")>();
  return { ...stores, useCurrentUser: stores.getCurrentUser };
});
const user = { id: "10", username: "listener-name", global_name: "Visible Listener", discriminator: "0", avatar: "private-avatar" };
const current = { ...user, id: "20", username: "me", nsfw_allowed: false };
beforeEach(() => emit("READY", { user: current, users: [user], guilds: [{ id: "100", name: "Server", owner_id: current.id, roles: [], members: [{ user, nick: "Server nickname", roles: [] }] }] }));
afterEach(() => emit("READY", { user: current, guilds: [] }));

test("blocked identities cannot expose avatars, names, listening details or clickable profiles", () => {
  emit("RELATIONSHIP_ADD", { id: user.id, type: 2, user });
  const html = renderToStaticMarkup(<WidgetIdentity guildId="100" userId={user.id} rank={1} secondary="Private latest track"><a href="https://open.spotify.com/track/private">Private track</a></WidgetIdentity>);
  expect(html).toContain("Blocked User");
  expect(html).toContain("disabled");
  expect(html).not.toMatch(/Server nickname|Visible Listener|listener-name|private-avatar|Private latest track|Private track|spotify\.com/);
});

test("ignored identities hide media and activity controls", () => {
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: user.id, timestamp: "2026-01-01T00:00:00Z" });
  const html = renderToStaticMarkup(<WidgetIdentity guildId="100" userId={user.id} secondary="Hidden song"><button>Open game</button></WidgetIdentity>);
  expect(html).toContain("Ignored User");
  expect(html).not.toMatch(/Hidden song|Open game|private-avatar|Visible Listener/);
});

test("unresolved member records render no invented identity or action", () => {
  expect(renderToStaticMarkup(<WidgetIdentity guildId="100" userId="missing" secondary="song" />)).toBe("");
});

test("visible identities use guild names and expose real profile controls", () => {
  const html = renderToStaticMarkup(<WidgetIdentity guildId="100" userId={user.id} secondary="Latest song" />);
  expect(html).toContain("Server nickname");
  expect(html).toContain("Latest song");
  expect(html).toContain("private-avatar");
  expect(html).not.toContain("disabled");
});

test("restricted or disabled game profiles do not offer a details button or fallback external link", () => {
  const application = { id: "30", name: "Game" };
  for (const game of [
    { id: "40", name: "Game", game_flags: 1 },
    { id: "40", name: "Game", content_classification: { developer_age_restricted: true } },
  ]) {
    const html = renderToStaticMarkup(<GameButton resolved={{ application, game }} />);
    expect(html).toContain("Game");
    expect(html).not.toMatch(/<button|href=/);
  }
});
