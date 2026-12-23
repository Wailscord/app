import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { emit } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { getMessage, useMessageStore } from "@/stores/message";
import { select, useSelectedChannelStore } from "@/stores/selected";
import { useUserStore } from "@/stores/user";
import { messageText, MessageType } from "../../constants";
import { reviewSquadInvite, squadSource, watchSquadInvite } from "./squad";
import { SystemMessage } from "./SystemMessage";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: {}, NativeEvents: {}, proxied: (s: string) => s }));
const me = { id: "10", username: "Wren", avatar: null, global_name: null, discriminator: "0" };
const peer = { ...me, id: "11", username: "Nova" };
const dm: Channel = { id: "21", type: ChannelType.DM, recipient_ids: [peer.id] };
const ready = { user: me, users: [peer], session_id: "gateway", auth_session_id_hash: "account", guilds: [],
  private_channels: [dm], relationships: [{ id: peer.id, user: peer, type: 1 }] };
const invite = { id: "1066145100595200712", subscription: "31", primary_user: peer.id, user_id: me.id };
const owner = { ...invite, primary_user: me.id, user_id: peer.id };
const subscription = { id: "41", status: 1, type: 1, user_id: me.id, items: [{ plan_id: "51", quantity: 1 }] };
const stores = [useUserStore, useMessageStore, useSelectedChannelStore, useLurkingStore];
const ok = (body: unknown) => ({ status: 200, body });
const writes = () => service.request.mock.calls.filter(([method]) => method !== "GET");
const current = () => true;
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function enter(sent = false, content = invite.id) {
  const row = { id: "92", channel_id: dm.id, author: sent ? me : peer, content, type: MessageType.PREMIUM_GROUP_INVITE,
    timestamp: "2027-01-03T10:00:00Z", mentions: [], embeds: [], attachments: [], mention_roles: [] };
  emit("READY", { ...ready, cached_messages: { [dm.id]: [row] } });
  select(null, dm.id);
  const message = getMessage(dm.id, row.id);
  assert(message);
  return message;
}
function render() {
  const message = getMessage(dm.id, "92");
  assert(message);
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
  return renderToStaticMarkup(<SystemMessage message={message} channel={dm} compact={false} />);
}
async function load(sent = false) {
  const source = squadSource(enter(sent), dm);
  assert(source);
  const off = watchSquadInvite(source);
  const off2 = watchSquadInvite(source);
  off?.();
  await tick();
  off2?.();
  return source;
}
function replies(row: unknown = invite, plans: unknown = [], membership: unknown = null) {
  service.request.mockImplementation(async (method: string, path: string) => {
    if (method !== "GET") return { status: 204, body: null };
    switch (path) {
      case `/users/@me/premium-group/invites/${invite.id}`: return ok(row);
      case "/users/@me/premium-group/membership": return ok(membership);
      case "/users/@me/billing/subscriptions": return ok(plans);
      default: throw new Error("Unrecognized request");
    }
  });
}

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  service.request.mockReset();
  replies();
});
afterEach(() => {
  emit("LOGOUT", null);
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
  vi.unstubAllGlobals();
});

test("a visible DM shares one lookup and doesn't expose the invite id in replies or copy", async () => {
  await load();
  expect(service.request.mock.calls.filter(([, path]) => path.endsWith(invite.id))).toHaveLength(1);
  const html = render();
  expect(html).toContain("Nova sent you a Nitro Squad plan invite");
  expect(html).toContain("36320645875479");
  expect(html).toContain("See Invite");
  expect(html).not.toContain(invite.id);
  const message = getMessage(dm.id, "92");
  assert(message);
  expect(messageText(message, "copy")).toBe("");
  expect(messageText(message, "summary")).toBe("");
  expect(squadSource({ ...message }, dm)).toBeUndefined();
  expect(squadSource(enter(false, "31/invite"), dm)).toBeUndefined();
});

test.each([false, true])("recipient confirms against a fresh plan, existing subscription: %s", async (existing) => {
  replies(invite, existing ? [subscription] : []);
  const source = await load();
  const review = await reviewSquadInvite(source, current);
  expect(review.existing).toBe(existing);
  expect(writes()).toEqual([]);
  const request = review.confirm();
  await expect(review.confirm()).rejects.toThrow();
  await request;
  expect(writes()).toEqual([["PATCH", "/users/@me/billing/subscriptions/31/members/10/invite", null, undefined]]);
  expect(render()).toContain("squad just got a whole lot better");
  await expect(review.confirm()).rejects.toThrow();
  expect(writes()).toHaveLength(1);
});

test("only a verified primary owner can cancel the exact member invitation", async () => {
  replies(owner, [], { subscription_id: "41", member_type: 1 });
  const source = await load(true);
  expect(render()).toContain("You invited Nova to your Nitro Squad");
  await expect(reviewSquadInvite(source, current)).rejects.toThrow();
  replies(owner, [], { subscription_id: "31", member_type: 1 });
  const review = await reviewSquadInvite(source, current);
  expect(writes()).toEqual([]);
  await review.confirm();
  expect(writes()).toEqual([["DELETE", "/users/@me/billing/subscriptions/31/members/11/invite", null, undefined]]);
  expect(render()).toContain("Subscription Settings");
});

test.each([{ id: "999" }, { user_id: "12" }, { primary_user: "12" }, { subscription: "../31" },
  { accepted_at: "2027-01-01" }, { accepted_at: "2027-01-01", removed_at: "2027-01-02" }])("unrelated or resolved invite is inert: %o", async (patch) => {
  replies({ ...invite, ...patch });
  const source = await load();
  await expect(reviewSquadInvite(source, current)).rejects.toThrow();
  expect(writes()).toHaveLength(0);
  const html = render();
  expect(html).toMatch(/<button[^>]+disabled/);
  expect(html).toContain("removed_at" in patch ? "invite canceled" : "accepted_at" in patch ? "whole lot better" : "Something went wrong");
});

test.each(["plan added", "plan replaced", "member", "removed", "new invite", "changed subscription", "foreign subscription", "invalid membership"])("declines stale review: %s", async (reason) => {
  replies(invite, reason === "plan replaced" ? [subscription] : []);
  const source = await load();
  const review = await reviewSquadInvite(source, current);
  switch (reason) {
    case "plan added": replies(invite, [subscription]); break;
    case "plan replaced": replies(invite, [{ ...subscription, items: [{ plan_id: "52", quantity: 1 }] }]); break;
    case "member": replies(invite, [], { subscription_id: "31", member_type: 2 }); break;
    case "removed": replies({ ...invite, removed_at: "2027-01-03" }); break;
    case "new invite": replies({ ...invite, id: "32" }); break;
    case "changed subscription": replies({ ...invite, subscription: "36" }); break;
    case "foreign subscription": replies(invite, [{ ...subscription, user_id: "12" }]); break;
    case "invalid membership": replies(invite, [], {}); break;
  }
  await expect(review.confirm()).rejects.toThrow();
  expect(writes()).toHaveLength(0);
  if (reason === "removed") expect(render()).toContain("invite canceled");
});

test.each(["close", "blocked", "hidden recipient", "new session", "reconnect", "deleted", "switched DM"])("losing authority during the final check prevents submission: %s", async (reason) => {
  let open = true;
  const source = await load();
  const review = await reviewSquadInvite(source, () => open);
  service.request.mockImplementationOnce(async () => {
    switch (reason) {
      case "close": open = false; break;
      case "blocked": emit("RELATIONSHIP_ADD", { type: 2, id: peer.id }); break;
      case "hidden recipient": emit("CHANNEL_UPDATE", { ...dm, recipient_ids: ["12"] }); break;
      case "new session": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" }); break;
      case "reconnect": emit("CONNECTION_CLOSED", null); break;
      case "deleted": emit("MESSAGE_DELETE", { id: "92", channel_id: dm.id }); break;
      case "switched DM": select(null, "30"); break;
    }
    return ok(null);
  });
  await expect(review.confirm()).rejects.toThrow();
  expect(writes()).toHaveLength(0);
});

test("already accepted cancellation conflicts settle on accepted instead of retrying a removal", async () => {
  const membership = { subscription_id: "31", member_type: 1 };
  replies(owner, [], membership);
  const source = await load(true);
  const review = await reviewSquadInvite(source, current);
  service.request.mockResolvedValueOnce(ok(membership)).mockResolvedValueOnce(ok(owner))
    .mockResolvedValueOnce({ status: 400, body: { code: 100125, message: "private response" } });
  await expect(review.confirm()).rejects.toMatchObject({ code: 100125 });
  expect(render()).toContain("invite accepted");
  expect(render()).not.toContain("Cancel Invite");
});

test("a missing invite doesn't leak the provider's error body or enable a write", async () => {
  service.request.mockResolvedValue({ status: 404, body: { message: "private response" } });
  await load();
  const html = render();
  expect(html).toContain("invite canceled");
  expect(html).not.toContain("private response");
  expect(html).toMatch(/<button[^>]+disabled/);
});
