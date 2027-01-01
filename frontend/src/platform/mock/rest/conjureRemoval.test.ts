import { afterAll, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import type { AppIntegration } from "@/stores/actions/guildIntegrations";
import { on } from "../emitter";
import { G } from "../fixtures/guilds";
import { projectBots } from "../fixtures/users";
import { gatewaySend } from "../gateway";
import type { MemberListUpdate } from "../memberList";
import { mockState } from "../state";
import { projectId } from "../fixtures/linkDemos";

vi.hoisted(() => { vi.stubGlobal("location", new URL("https://localhost/?mock&stage=connected&integrations=admin&conjure=restricted")); });
vi.mock("@/platform/native", () => ({ proxied: (url: string) => url }));
afterAll(() => vi.unstubAllGlobals());

test("an in-flight member list cannot resurrect an unpublished bot or delete a protected channel", () => {
  vi.useFakeTimers();
  const state = mockState(), { id, ch } = G.lounge;
  const room = ch["sketch-pad"], protectedRoom = ch.gallery;
  const [main, preview] = projectBots;
  const path = `/guilds/${id}/integrations`;
  const installed = () => (request("GET", path, null, null).body as AppIntegration[]).filter((entry) => entry.type === "discord");
  const subscribe = () => gatewaySend(37, { subscriptions: { [id]: { channels: { [ch.general]: [[0, 99]] } } } });
  const snapshots: string[][] = [];
  const off = on("discord:dispatch", (event) => {
    const { t, d } = event as { t: string; d: MemberListUpdate };
    if (t === "GUILD_MEMBER_LIST_UPDATE") snapshots.push(d.ops.flatMap((op) => op.items.flatMap((item) => "member" in item ? [item.member.user.id] : [])));
  });
  try {
    subscribe();
    vi.advanceTimersByTime(60);
    expect(snapshots.at(-1)).toEqual(expect.arrayContaining([main.id, preview.id]));
    snapshots.length = 0;
    const live = installed().find((row) => row.application.id === main.id);
    expect(request("DELETE", `${path}/${live?.id}`, null, null).status).toBe(403);
    subscribe();
    expect(request("POST", `/conjure/projects/${projectId}/unpublish`, null, {
      guild_id: id, also_remove_preview_bot: false, delete_channels: true,
    }).status).toBe(204);
    expect(snapshots.at(-1)).toContain(preview.id);
    expect(snapshots.at(-1)).not.toContain(main.id);
    vi.advanceTimersByTime(60);
    expect(snapshots.flat()).not.toContain(main.id);
    expect(installed().map((entry) => entry.application.id)).toContain(preview.id);
    expect(state.channels.has(room)).toBe(false);
    expect(state.channels.has(protectedRoom)).toBe(true);
  } finally {
    off();
    vi.useRealTimers();
  }
});
