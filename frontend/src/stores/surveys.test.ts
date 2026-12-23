import { beforeEach, expect, test, vi } from "vitest";

const { api, usageShared } = vi.hoisted(() => ({ api: vi.fn(), usageShared: vi.fn() }));
vi.unmock("@/stores/surveys");
vi.mock("./actions/messages", () => ({ api }));
vi.mock("@/platform/native", () => ({ DiscordService: { usageShared } }));
vi.mock("./user", async (original) => ({ ...await original<typeof import("./user")>(), getCurrentUserId: () => "1" }));

import { surveyAction, useSurveys } from "./surveys";

const survey = { id: "1", key: "after-block", prompt: "How was it?", cta: "Answer", url: "https://example.org" };
beforeEach(() => {
  api.mockReset().mockResolvedValue({ survey });
  usageShared.mockReset().mockResolvedValue(false);
  useSurveys.setState({ current: null, hidden: {}, lastAction: 0 });
});

test("an action asks at its own rate, and then not again for ten hours", async () => {
  const chance = vi.spyOn(Math, "random").mockReturnValue(0.5);
  surveyAction("user_blocked");
  expect(usageShared).not.toHaveBeenCalled();
  chance.mockReturnValue(0.005);
  surveyAction("user_blocked");
  await vi.waitFor(() => expect(useSurveys.getState().current?.key).toBe("after-block"));
  surveyAction("nitro_unsubbed");
  expect(usageShared).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledTimes(1);
  chance.mockRestore();
});

test("a failed request leaves the next action free to ask", async () => {
  api.mockRejectedValueOnce(new Error("offline"));
  surveyAction("nitro_unsubbed");
  await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(1));
  surveyAction("nitro_unsubbed");
  await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(useSurveys.getState().lastAction).not.toBe(0));
});

test("the recommendation survey is only asked for when its answer can be sent", async () => {
  const chance = vi.spyOn(Math, "random").mockReturnValue(0);
  surveyAction("nps_trigger");
  await vi.waitFor(() => expect(usageShared).toHaveBeenCalledTimes(1));
  await Promise.resolve();
  expect(api).not.toHaveBeenCalled();
  surveyAction("user_blocked");
  await vi.waitFor(() => expect(api.mock.lastCall?.[3]).toEqual({ supports_native: ["true"] }));
  useSurveys.setState({ lastAction: 0 });
  usageShared.mockResolvedValue(true);
  surveyAction("nps_trigger");
  await vi.waitFor(() => expect(api.mock.lastCall?.slice(2)).toEqual([{ action_type: "nps_trigger", metadata: undefined }, { supports_native: ["true"], supports_nps: ["true"] }]));
  chance.mockRestore();
});
