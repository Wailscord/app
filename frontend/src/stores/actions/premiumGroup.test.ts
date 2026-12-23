import { afterAll, afterEach, assert, expect, test, vi } from "vitest";
import { on } from "@/platform/mock/emitter";
import { ME, U } from "@/platform/mock/fixtures/users";
import { billingRoutes } from "@/platform/mock/rest/billing";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "../dispatcher";
import { getCurrentUser } from "../user";
import { fetchSubscriptions, squadRole } from "./billing";
import { privatePanelSession } from "./privatePanelSession";
import { inviteToSquad, loadSquad, removeSquadSeat, squadCandidates, type Candidate } from "./premiumGroup";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: {}, NativeEvents: {}, proxied: (s: string) => s }));
const writes = () => service.request.mock.calls.filter(([method]) => method !== "GET");
const updates = on("discord:dispatch", (event) => {
  const { t, d } = event as { t: string; d: unknown };
  if (t === "USER_UPDATE") emit(t, d);
});
afterAll(updates);
afterEach(() => {
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
});
async function open(mode = "sent") {
  vi.stubGlobal("location", { search: `?mock&gifts=group-${mode}` });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  const state = createState(), group = state.squad;
  assert(group);
  const request = async (method: string, path: string, query: Record<string, string[]> | null, body: Record<string, unknown>) => {
    for (const route of billingRoutes) {
      const params = route.pattern.exec(path)?.slice(1);
      if (params && route.method === method) return structuredClone(route.handler({ path, method, params, query: query ?? {}, body: body ?? {} }, state));
    }
    throw new Error("Unexpected route");
  };
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(state));
  let mounted = true;
  const session = privatePanelSession(() => mounted);
  const { squad: plan } = await fetchSubscriptions(session);
  const roster = await loadSquad(session, plan);
  return { state, group, session, plan, roster, request, close: () => { mounted = false; } };
}

test("owner counts accepted seats separately, includes pending reservations and can invite from later pages", async () => {
  const { roster, session, plan } = await open();
  expect(squadRole(getCurrentUser())).toBe("owner");
  expect(roster.members.map((seat) => seat.user.id)).toEqual([U.milo.id]);
  expect(roster.invited.map((seat) => seat.user.id)).toEqual([U.nova.id]);
  expect(roster.available).toBe(3);
  expect(JSON.stringify(roster)).not.toMatch(/email|payment_source|mfa_enabled/);
  const rows: Candidate[] = [];
  let index: number | null = 0;
  while (index !== null) {
    const page = await squadCandidates(session, roster, "", index);
    rows.push(...page.rows);
    index = page.next;
  }
  expect(rows.find((row) => row.user.id === U.otto.id)?.eligible).toBe(false);
  expect(rows.some((row) => row.user.id === U.nova.id)).toBe(false);
  expect(rows.some((row) => row.user.id === U.iris.id)).toBe(false);
  expect(writes()).toHaveLength(0);
  const last = rows.filter((row) => row.eligible).slice(-3);
  const result = await inviteToSquad(session, roster, last);
  expect(result.filter((row) => row.sent).map((row) => row.user.id)).toEqual(last.map((row) => row.user.id));
  expect((await loadSquad(session, plan)).available).toBe(0);
  expect(writes()).toHaveLength(1);
});

test("partial success only opens an invitation for the successful user, preserving input selection", async () => {
  const { state, session, roster, plan } = await open("mixed");
  const lena = (await squadCandidates(session, roster, "lena", 0)).rows[0];
  const kai = (await squadCandidates(session, roster, "kai", 0)).rows[0];
  const result = await inviteToSquad(session, roster, [kai, lena]);
  expect(result.map(({ user, sent }) => [user.id, sent])).toEqual([[U.lena.id, true], [U.kai.id, false]]);
  expect(writes()[0]).toEqual(["POST", `/users/@me/billing/subscriptions/${roster.plan.id}/invites`, null, { user_ids: [U.kai.id, U.lena.id] }]);
  const dm = state.privateChannels.find((c) => c.recipient_ids?.[0] === U.lena.id);
  assert(dm);
  expect(state.messages.get(dm.id)?.at(-1)?.type).toBe(64);
  expect((await loadSquad(session, plan)).available).toBe(2);
});

test.each(["paused", "full"])("%s owner cannot search or issue invitations", async (mode) => {
  const { roster, session } = await open(mode);
  expect(roster.canInvite).toBe(false);
  await expect(squadCandidates(session, roster, "", 0)).rejects.toThrow();
  await expect(inviteToSquad(session, roster, [{ user: U.yuki, eligible: true }])).rejects.toThrow();
  expect(writes()).toHaveLength(0);
});

test.each(["ineligible", "duplicate", "capacity", "stale", "blocked", "role", "different plan", "expired review", "closed", "account"])("%s selection fails before a write", async (condition) => {
  const { roster, group, state, session, close } = await open();
  const row = (await squadCandidates(session, roster, condition === "ineligible" ? "otto" : "lena", 0)).rows[0];
  assert(row);
  const picks = [row];
  switch (condition) {
    case "duplicate": picks.push(row); break;
    case "capacity": picks.push(...[U.kai, U.ada, U.yuki].map((user) => ({ user, eligible: true }))); break;
    case "stale": group.seats.push({ user: U.lena, id: "77", accepted_at: null, removed_at: null }); break;
    case "blocked": emit("RELATIONSHIP_ADD", { id: row.user.id, type: 2 }); break;
    case "role": emit("USER_UPDATE", { id: ME.id, premium_state: null }); break;
    case "different plan": state.guildBoosts.subscriptions[0].items[0].plan_id = "511651880837840896"; break;
    case "expired review": state.guildBoosts.subscriptions[0].status = 3; break;
    case "closed": close(); break;
    case "account": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "another" }); break;
  }
  await expect(inviteToSquad(session, roster, picks)).rejects.toThrow();
  expect(writes()).toHaveLength(0);
});

test("member sees accepted users only, cannot remove anyone else, and leaves via the self seat", async () => {
  const { roster, session, group } = await open("accepted");
  group.seats.push({ user: U.ada, id: "77", accepted_at: null, removed_at: null });
  expect((await loadSquad(session)).invited).toEqual([]);
  expect(squadRole(getCurrentUser())).toBe("member");
  const mine = roster.members.find((seat) => seat.user.id === ME.id), other = roster.members.find((seat) => seat.user.id === U.milo.id);
  assert(mine && other);
  await expect(removeSquadSeat(session, roster, other)).rejects.toThrow();
  await expect(squadCandidates(session, roster, "", 0)).rejects.toThrow();
  expect(writes()).toHaveLength(0);
  await removeSquadSeat(session, roster, mine);
  expect(writes()[0].slice(0, 2)).toEqual(["DELETE", `/users/@me/billing/subscriptions/${group.subscription}/members/${ME.id}`]);
  expect(squadRole(getCurrentUser())).toBeUndefined();
});

test("an invite accepted before the final GET never turns a withdrawal into a removal", async () => {
  const { session, roster, group } = await open();
  group.seats[0].accepted_at = "2026-09-11T00:00:00Z";
  await expect(removeSquadSeat(session, roster, roster.invited[0])).rejects.toThrow();
  expect(writes()).toHaveLength(0);
});

test("withdrawal and removal use distinct endpoints and a concurrent request cannot consume the seat twice", async () => {
  const { session, roster, plan } = await open();
  const first = removeSquadSeat(session, roster, roster.invited[0]);
  await expect(removeSquadSeat(session, roster, roster.invited[0])).rejects.toThrow();
  await first;
  const fresh = await loadSquad(session, plan);
  await removeSquadSeat(session, fresh, fresh.members[0]);
  const base = `/users/@me/billing/subscriptions/${roster.plan.id}/members`;
  expect(writes().map(([method, path]) => [method, path])).toEqual([["DELETE", `${base}/${U.nova.id}/invite`], ["DELETE", `${base}/${U.milo.id}`]]);
  expect((await loadSquad(session, plan)).available).toBe(5);
});

test("mismatched and duplicate members, a repeated cursor and a foreign invite result are rejected", async () => {
  const { session, roster, plan, request } = await open();
  const owner = { member_type: 1, user: ME };
  for (const body of [[{ ...owner, user: U.ada }], [owner, { ...owner, member_type: 2 }]]) {
    service.request.mockResolvedValueOnce({ status: 200, body });
    await expect(loadSquad(session, plan)).rejects.toThrow();
  }
  service.request.mockResolvedValueOnce({ status: 200, body: { users: [U.ada], next_index: 3 } });
  await expect(squadCandidates(session, roster, "", 3)).rejects.toThrow();
  service.request.mockImplementation((...args: Parameters<typeof request>) => args[0] === "POST"
    ? { status: 200, body: { invited_users: [U.otto.id], ineligible_users: [] } } : request(...args));
  await expect(inviteToSquad(session, roster, [{ user: U.ada, eligible: true }])).rejects.toThrow();
  expect(writes()).toHaveLength(1);
});
