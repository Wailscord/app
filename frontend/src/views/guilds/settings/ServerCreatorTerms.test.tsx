import { expect, test, vi } from "vitest";
import { acceptMonetizationTerms } from "./ServerCreatorTerms";

vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: {}, NativeEvents: {}, isMock: false, proxied: (url: string) => url }));

test("the terms are only accepted after the box is ticked", async () => {
  const request = vi.fn(async () => undefined as never);
  await expect(acceptMonetizationTerms({ request }, "10", false)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  await acceptMonetizationTerms({ request }, "10", true);
  expect(request.mock.calls).toEqual([["POST", "/guilds/10/creator-monetization/accept-terms"]]);
});
