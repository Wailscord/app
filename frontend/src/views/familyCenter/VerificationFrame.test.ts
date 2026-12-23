import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { listenForVerification } from "./VerificationFrame";
import { useUserStore } from "@/stores";

const session = vi.hoisted(() => ({ epoch: 1 }));
vi.mock("@/stores/familyCenter", () => ({ useFamilyCenter: { getState: () => session } }));
vi.mock("@/platform/native", () => ({ proxied: (url: string) => url, DiscordService: {} }));

const origin = "https://verification.example:9443";
function attach(manual = false) {
  const frame = { contentWindow: {} } as HTMLIFrameElement;
  const onClose = vi.fn(), complete = vi.fn();
  const stop = listenForVerification(frame, {
    epoch: session.epoch, url: `${origin}/session`, onClose,
    method: manual ? undefined : { complete, chooseAnother: vi.fn() },
  });
  const post = (eventType: string, from = origin, source: object | null = frame.contentWindow) => {
    window.dispatchEvent(Object.assign(new Event("message"), { origin: from, source, data: { eventType } }));
  };
  return { post, stop, onClose, complete };
}

beforeEach(() => {
  useUserStore.setState({ authSession: { hash: "owner" } });
  vi.stubGlobal("window", new EventTarget());
});
afterEach(() => {
  vi.unstubAllGlobals();
  useUserStore.setState({ authSession: null });
});

test("only the selected frame at its exact origin can finish a method, once", () => {
  const { post, complete, onClose } = attach();
  for (const type of ["Widget.ExitReview", "Verification.Result"]) {
    post(type, "https://verification.example");
    post(type, origin, {});
    post(type, origin, null);
  }
  expect(complete).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  post("Verification.Result");
  post("Verification.Result");
  post("Widget.ExitReview");
  expect(complete).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
});

test("a frame mounted without a signed-in owner cannot report completion or exit", () => {
  useUserStore.setState({ authSession: null });
  const { post, stop, complete, onClose } = attach();
  post("Verification.Result");
  post("Widget.ExitReview");
  stop();
  expect(complete).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

test("manual results leave review open until the trusted widget exits", () => {
  const { post, onClose } = attach(true);
  post("Verification.Result");
  post("Widget.ExitReview", origin, {});
  expect(onClose).not.toHaveBeenCalled();
  post("Widget.ExitReview");
  post("Widget.ExitReview");
  expect(onClose).toHaveBeenCalledOnce();
});

test.each(["reload", "logout", "reauth"])("retired frames lose authority on %s", (change) => {
  const { post, stop, onClose, complete } = attach();
  if (change === "reload") stop();
  else if (change === "reauth") useUserStore.setState({ authSession: { hash: "owner" } });
  else session.epoch++;
  post("Verification.Result");
  post("Widget.ExitReview");
  expect(onClose).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});
