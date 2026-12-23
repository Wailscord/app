import { expect, it } from "vitest";
import { nitroTenure } from "./nitroTenure";

const now = Date.UTC(2026, 11, 20);
const since = (days: number) => ({ premium_since: new Date(now - days * 86_400_000).toISOString(), badges: [] });

it("tells a new member how far the first badge is and never awards one for Nitro Credits", () => {
  expect(nitroTenure(since(10), false, now)?.status).toBe("upcoming");
  expect(nitroTenure(since(100), false, now)?.status).toBe("earned");
  expect(nitroTenure(since(100), true, now)?.status).toBe("withheld");
  expect(nitroTenure({ badges: [] }, false, now)).toBeUndefined();
});
