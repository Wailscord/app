import { expect, test } from "vitest";
import { launcherNews, type LabelledActivity } from "./launcherNews";

const now = Date.parse("2026-10-10T00:00:00Z"), at = (days: number) => new Date(now + days * 86_400_000).toISOString();
const activity = (from: number, until: number, omit: string[] = []): LabelledActivity =>
  ({ client_platform_config: { web: { label_from: at(from), label_until: at(until), omit_badge_from_surfaces: omit } } });

test("the newest running label badges the call's activity button", () => {
  expect(launcherNews([activity(-5, 1), activity(-2, 3), activity(1, 4), activity(-9, -1)], now)?.from).toBe(Date.parse(at(-2)));
  expect(launcherNews([activity(-1, 1, ["voice_launcher"]), activity(-3, 1, ["text_launcher"])], now)?.from).toBe(Date.parse(at(-3)));
  expect(launcherNews([{}, { client_platform_config: { web: null } }], now)).toBeNull();
});
