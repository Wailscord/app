import { afterEach, assert, expect, test, vi } from "vitest";
import { DMS } from "../fixtures/dms";
import { ME, U } from "../fixtures/users";
import { request } from "../index";
import * as mock from "../state";
import { isRecord } from "./core";

function session(mode: string) {
  vi.stubGlobal("location", new URL(`http://localhost/?mock&stage=connected&gifts=chat-${mode}`));
  const state = mock.createState();
  vi.spyOn(mock, "mockState").mockReturnValue(state);
  return state;
}

const dm = DMS.nova.id;
function preview(code: string, agreement = false) {
  return request("GET", `/entitlements/gift-codes/${code}`, {
    with_application: ["false"], with_subscription_plan: ["true"], with_gift_subscription_agreement: [String(agreement)],
  }, null);
}
function redeem(code: string, channel_id: string | null = dm, extra = {}) {
  return request("POST", `/entitlements/gift-codes/${code}/redeem`, null, { channel_id, gateway_checkout_context: null, ...extra });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("recurring previews withhold the agreement until requested and never consume the gift", () => {
  const state = session("recurring");
  const code = "NEXT1234GIFT";
  const wallet = state.gameCommerce.walletBalance;
  const initial = preview(code).body;
  assert(isRecord(initial));
  expect(initial).toMatchObject({ code, user: { id: U.nova.id }, uses: 0, redeemed: false });
  expect(initial).not.toHaveProperty("gift_subscription_agreement");
  expect(preview(code, true).body).toEqual({ ...initial, gift_subscription_agreement: { renews: true } });
  expect(redeem(code, dm, { payment_source_id: null }).status).toBe(400);
  expect(redeem(code, dm, { gateway_checkout_context: {} }).status).toBe(400);
  expect(preview(code).body).toEqual(initial);
  expect(redeem(code).body).toMatchObject({ user_id: ME.id, sku_id: "521847234246082599" });
  expect(redeem(code, null).status).toBe(400);
  expect(preview(code).body).toMatchObject({ uses: 1, redeemed: true });
  expect(state.gameCommerce.walletBalance).toBe(wallet);
  session("recurring");
  expect(preview(code).body).toEqual(initial);
});

test("a real channel, foreign author, or stale link is not authority for a chat redemption", () => {
  const state = session("plain");
  const code = "NOVA1234GIFT";
  const messages = state.messages.get(dm);
  const gift = messages?.pop();
  assert(messages && gift);
  expect(redeem(code).status).toBe(403);
  for (const replacement of [{ channel_id: DMS.lena.id }, { author: U.lena }, { content: `${gift.content}OTHER` },
    { content: `\`${gift.content}\`` }, { webhook_id: U.nova.id }]) {
    messages.push({ ...gift, ...replacement });
    expect(redeem(code).status).toBe(403);
    messages.pop();
  }
  messages.push(gift);
  for (const id of ["", "0", "123", DMS.lena.id]) expect(redeem(code, id).status).toBe(403);
  const channels = state.privateChannels;
  state.privateChannels = channels.filter((channel) => channel.id !== dm);
  expect(redeem(code).status).toBe(403);
  state.privateChannels = channels;
  expect(redeem(code).status).toBe(200);
});

test("a wrapped gift is bound to the embedded URL, not a code in its personal note", () => {
  const state = session("wrapped");
  const message = state.messages.get(dm)?.at(-1);
  assert(message);
  message.content = "https://discord.gift/MOCK1234GIFT";
  expect(redeem("MOCK1234GIFT").status).toBe(403);
  expect(redeem("WRAP1234GIFT").status).toBe(200);
  expect(redeem("MOCK1234GIFT", null).status).toBe(200);
  expect(redeem("DEAD1234GIFT", null).body).toMatchObject({ code: 50050 });
  expect(preview("DEAL1234PROM", true).body).toMatchObject({ promotion: { id: expect.any(String) } });
  expect(redeem("DEAL1234PROM", null).status).toBe(404);
});

test("an account cannot take a second copy, and a second code in the same message is independent", () => {
  session("multiple");
  expect(redeem("MORE1234GIFT").status).toBe(200);
  expect(redeem("MORE1234GIFT").body).toMatchObject({ code: 50051 });
  expect(preview("MORE1234GIFT").body).toMatchObject({ uses: 2, max_uses: 3, redeemed: true });
  expect(redeem("NOVA1234GIFT").status).toBe(200);
});

test.each([
  ["expired", "LATE1234GIFT", 10038], ["self-expired", "SELF1234GIFT", 10038], ["self", "OfflineGift00001", 50054],
  ["blocked", "NOVA1234GIFT", 50001], ["suppressed", "NOVA1234GIFT", 50001], ["disabled", "CARD1234GIFT", 50035],
  ["premium", "SUBS1234GIFT", 100023], ["claimed", "DONE1234GIFT", 50051], ["exhausted", "USED1234GIFT", 50050],
] as const)("%s gifts remain unchanged after an explicit attempt", (mode, code, error) => {
  session(mode);
  const before = preview(code);
  const failure = redeem(code);
  assert(before.status === 200 && isRecord(failure.body));
  expect(failure.body.code).toBe(error);
  expect(failure.body.message).not.toContain(code);
  expect(preview(code)).toEqual(before);
});
