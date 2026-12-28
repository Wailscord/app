import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { mockState } from "@/platform/mock/state";
import { emit, getChannel, useChannelStore, useGuildStore, useMemberStore, useUserStore } from "@/stores";
import { loadMemberActions, useMemberActions } from "@/stores/actions/memberActions";
import { NewMemberActionBar } from "./NewMemberActionBar";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: {}, NativeEvents: {}, proxied: (url: string) => url }));

const { id, ch } = G.lounge;
const DAY = 86_400_000;
const stores = [useChannelStore, useGuildStore, useMemberStore, useUserStore, useMemberActions];
const sync = () => { for (const store of stores) Object.assign(store.getInitialState(), store.getState()); };

function render() {
  sync();
  const channel = getChannel(ch.general);
  assert(channel);
  return renderToStaticMarkup(<NewMemberActionBar channel={channel} />);
}

function join(daysAgo: number, flags = 0) {
  emit("GUILD_MEMBER_UPDATE", { guild_id: id, user: ME, roles: [], joined_at: new Date(Date.now() - daysAgo * DAY).toISOString(), flags });
}

beforeEach(async () => {
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(mockState()));
  join(1);
  await loadMemberActions(id);
});
afterEach(() => { emit("LOGOUT", null); sync(); vi.useRealTimers(); });

test("the task above the composer goes away a week after joining, even if the app stays open", () => {
  expect(render()).toContain("Introduce yourself");
  vi.useFakeTimers({ now: Date.now() + 6 * DAY + 1000 });
  expect(render()).toBe("");
});

test("the task goes away once Discord reports the checklist as done", () => {
  join(1, 1 << 6);
  expect(render()).toBe("");
});
