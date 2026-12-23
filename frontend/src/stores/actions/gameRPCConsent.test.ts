import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useLurkingStore } from "../lurking";
import { useUserStore } from "../user";
import { installGameRPCConsent } from "./gameRPCConsent";

const native = vi.hoisted(() => ({ gameRPCConsents: vi.fn(), completeGameRPCConsent: vi.fn() }));
const review = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ AppService: native, NativeEvents: { onGameRPCConsent: () => () => {} } }));
vi.mock("@/views/connections/OAuthConsent", () => ({ confirmNativeOAuthConsent: review }));
const request = { id: "pending", accountId: "1", sessionId: "desktop" };
let close: (() => void) | undefined;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  useUserStore.setState({ currentUserId: "1", authSession: { hash: "same" } });
  useLurkingStore.setState({ connected: true, sessionId: "desktop" });
  native.gameRPCConsents.mockResolvedValue([request]);
  review.mockResolvedValue(true);
});
afterEach(() => { close?.(); vi.resetAllMocks(); });

test("only a decision in the requesting login reaches the native host", async () => {
  close = installGameRPCConsent();
  await vi.waitFor(() => expect(native.completeGameRPCConsent).toHaveBeenCalledWith("1", "desktop", "pending", true));
});

test("replacing the login during lookup prevents a previous request from opening", async () => {
  const listing = deferred<typeof request[]>();
  native.gameRPCConsents.mockReturnValueOnce(listing.promise);
  close = installGameRPCConsent();
  useUserStore.setState({ authSession: { hash: "same" } });
  listing.resolve([request]);
  await listing.promise;
  expect(review).not.toHaveBeenCalled();
  expect(native.completeGameRPCConsent).not.toHaveBeenCalled();
});

test("a positive decision queued before login replacement cannot be delivered afterward", async () => {
  const answer = deferred<boolean>();
  review.mockReturnValueOnce(answer.promise);
  close = installGameRPCConsent();
  await vi.waitFor(() => expect(review).toHaveBeenCalledOnce());
  answer.resolve(true);
  useUserStore.setState({ authSession: { hash: "same" } });
  await answer.promise;
  expect(native.completeGameRPCConsent).not.toHaveBeenCalled();
});
