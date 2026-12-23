import { afterEach, expect, test, vi } from "vitest";
import { DiscordAPIError } from "./actions/messages";
import { chatGift, finishGiftClaim, revokeChatGift, watchChatGift } from "./chatGifts";
import { emit } from "./dispatcher";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (s: string) => s }));
const code = "ChatGift0001";
const sku = { id: "521847234246082599", application_id: "521842831262875670", name: { default: "Nitro" } };
const body = { code, application_id: sku.application_id, sku_id: sku.id, store_listing: { sku },
  uses: 0, max_uses: 3, user: { id: "100000000000000002", username: "Rowan" },
  subscription_plan: { id: "511651880837840896", interval_count: 1, interval: 1, sku_id: sku.id } };
const ok = { status: 200, body };
function deferredGift() {
  let resolve!: (value: typeof ok) => void;
  const promise = new Promise<typeof ok>((done) => { resolve = done; });
  return { promise, resolve };
}
const visible = () => true;
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
afterEach(() => { emit("LOGOUT", null); request.mockReset(); });

test("same-code cards share an authorized GET; gateway uses can outrun the reply and cannot go backwards", async () => {
  const read = deferredGift();
  request.mockReturnValue(read.promise);
  const first = watchChatGift(code, false, visible), second = watchChatGift(code, false, visible);
  await Promise.resolve();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith("GET", `/entitlements/gift-codes/${code}`, {
    with_application: ["false"], with_subscription_plan: ["true"], with_gift_subscription_agreement: ["false"],
  });
  first?.();
  emit("GIFT_CODE_UPDATE", { code, uses: 2 });
  read.resolve(ok);
  await settle();
  expect(chatGift(code)).toMatchObject({ uses: 2, claimed: false, sender: "Rowan" });
  emit("GIFT_CODE_UPDATE", { code, uses: 1 });
  expect(chatGift(code)).toMatchObject({ uses: 2 });
  emit("GIFT_CODE_UPDATE", { code, uses: 3 });
  expect(chatGift(code)).toMatchObject({ uses: 3, claimed: true, redeemed: false });
  second?.();
  expect(chatGift(code)).toBeUndefined();
});

test("no viewer, bad input and a synchronous unmount cannot start a request", async () => {
  watchChatGift(code, false, () => false);
  watchChatGift("../redeem", true, visible);
  watchChatGift(code, true, visible)?.();
  await settle();
  expect(request).not.toHaveBeenCalled();
});

test.each(["revoke", "login", "disappear"])("a late valid preview cannot outlive %s", async (event) => {
  const read = deferredGift();
  request.mockReturnValue(read.promise);
  let open = true;
  const stop = watchChatGift(code, true, () => open);
  await Promise.resolve();
  expect(request).toHaveBeenCalledOnce();
  if (event === "revoke") revokeChatGift(code);
  else if (event === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "same" });
  else open = false;
  read.resolve(ok);
  await settle();
  expect(chatGift(code)).toBe(event === "revoke" ? "inactive" : undefined);
  stop?.();
});

test("failed verification never marks a claim; another session's claim and revocation update mounted cards", async () => {
  request.mockResolvedValue(ok);
  const stop = watchChatGift(code, true, visible);
  await settle();
  finishGiftClaim(code, new DiscordAPIError(400, { code: 40002 }));
  expect(chatGift(code)).toMatchObject({ claimed: false, redeemed: false });
  finishGiftClaim(code, new DiscordAPIError(400, { code: 50051 }));
  expect(chatGift(code)).toMatchObject({ claimed: false, redeemed: true });
  emit("GIFT_CODE_DELETE", { code });
  finishGiftClaim(code);
  expect(chatGift(code)).toBe("inactive");
  stop?.();
});

test.each([[429, 0, "limited"], [404, 10038, "inactive"], [403, 50283, "unsupported"], [503, 0, "failed"]])(
  "distinguishes HTTP %i with code %i from a valid gift", async (status, error, expected) => {
    request.mockResolvedValue({ status, body: { code: error, message: "private response" } });
    const stop = watchChatGift(code, false, visible);
    await settle();
    expect(chatGift(code)).toBe(expected);
    stop?.();
  });
