import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, RelationshipType } from "@/discord/types";
import { DMS } from "@/platform/mock/fixtures/dms";
import { ME, U } from "@/platform/mock/fixtures/users";
import { channelPath, navigate } from "@/router";
import { emit } from "@/stores";
import { dockedPanel, useUIState } from "@/views/uiState";
import { createFriendsWidget, rankedWidgetFavorites } from "./widgetFavorites";

vi.mock("@/platform/native", () => ({
  AppService: { setLocation: async () => undefined, notify: vi.fn(), setBadge: vi.fn() },
  DiscordService: { request: vi.fn() }, proxied: (url: string) => url,
}));

const messages = [{ id: "60", type: ChannelType.GUILD_TEXT }, { id: "61", type: ChannelType.GUILD_TEXT }];
const voice = { id: "62", type: ChannelType.GUILD_VOICE };
const initial = useUIState.getState();
function ready() {
  emit("READY", {
    user: ME, users: [U.nova, U.otto, U.lena], session_id: "desktop", auth_session_id_hash: "first",
    private_channels: [DMS.nova, DMS.otto, DMS.cleo, DMS.vex],
    relationships: [U.nova, U.otto].map((user) => ({ id: user.id, user, type: RelationshipType.FRIEND })),
    merged_presences: { friends: [{ user: { id: U.nova.id }, status: "online", activities: [] }] },
    guilds: [{ id: "5", owner_id: U.lena.id, joined_at: "2022-01-01T00:00:00Z", roles: [{ id: "5", permissions: "66560" }],
      channels: [...messages, voice], members: [{ user: ME, roles: [] }] }],
    read_state: [{ id: "60", mention_count: 2 }],
  });
}

beforeEach(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  });
  ready();
});
afterEach(() => {
  emit("LOGOUT", null);
  useUIState.setState(initial);
  vi.unstubAllGlobals();
});

test("online friends outrank recency, revoked friendships and unrelated accounts cannot inherit favorites", () => {
  const widget = createFriendsWidget(ME.id);
  const ids = new Map([[U.otto.id, 100], [U.nova.id, 10], [U.lena.id, 200]]);
  expect(rankedWidgetFavorites("friends", ids)).toEqual([U.nova.id, U.otto.id]);
  widget.getState().toggle("friends", U.nova.id);
  const saved = () => createFriendsWidget(ME.id).getState().favorites.friends;
  expect(rankedWidgetFavorites("friends", saved())).toEqual([U.nova.id]);
  expect(createFriendsWidget(U.lena.id).getState().favorites.friends.size).toBe(0);
  emit("RELATIONSHIP_REMOVE", { id: U.nova.id });
  expect(rankedWidgetFavorites("friends", saved())).toEqual([]);
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  widget.getState().toggle("friends", U.otto.id);
  expect(saved().has(U.otto.id)).toBe(false);
});

test("a notification priority never exposes a private request, revoked history or invisible voice channel", () => {
  const saved = new Map([["61", 20], ["60", 10], ["62", 25], [DMS.vex.id, 30], [DMS.cleo.id, 40], [DMS.otto.id, 50]]);
  expect(rankedWidgetFavorites("messages", saved)).toEqual(["60", DMS.otto.id, "61"]);
  expect(rankedWidgetFavorites("voice", saved)).toEqual([voice.id]);
  emit("RELATIONSHIP_ADD", { id: U.otto.id, type: RelationshipType.BLOCKED });
  emit("CHANNEL_UPDATE", { id: "60", permission_overwrites: [{ id: "5", type: 0, allow: "0", deny: "65536" }] });
  emit("CHANNEL_UPDATE", { id: voice.id, permission_overwrites: [{ id: "5", type: 0, allow: "0", deny: "1024" }] });
  expect(rankedWidgetFavorites("messages", saved)).toEqual(["61"]);
  expect(rankedWidgetFavorites("voice", saved)).toEqual([]);
});

test("reopening Friends replaces only this conversation's dock and preserves the other treatment", () => {
  navigate(channelPath(null, DMS.otto.id));
  const ui = useUIState.getState();
  ui.setFriendsOpen(DMS.otto.id, false, false);
  ui.setSidePanel(DMS.nova.id, { kind: "profile", userId: U.nova.id });
  ui.setSidePanel(DMS.otto.id, { kind: "search", scope: "dm", id: DMS.otto.id, query: "plans", sessionId: "here" });
  ui.setFriendsOpen(DMS.nova.id, true, true);
  expect(dockedPanel(useUIState.getState().sidePanels, DMS.otto)?.kind).toBe("search");
  ui.setFriendsOpen(DMS.otto.id, true, true);
  const result = useUIState.getState();
  expect(dockedPanel(result.sidePanels, DMS.otto)).toBeUndefined();
  expect(dockedPanel(result.sidePanels, DMS.nova)?.kind).toBe("profile");
  expect(result).toMatchObject({ friendsOpen: false, friendsAppBarOpen: true });
});
