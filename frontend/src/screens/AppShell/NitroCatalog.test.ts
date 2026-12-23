import { describe, expect, it } from "vitest";
import { currentNitroPlan, planStatus } from "./NitroCatalog";

describe("Nitro home subscription labels", () => {
  it("keeps legacy subscribers distinct from both plans for sale", () => {
    expect(planStatus(currentNitroPlan({ premium_type: 1 }))).toBe("Current Plan: Nitro Classic");
    expect(planStatus(currentNitroPlan({ premium_type: 2 }))).toBe("Current Plan: Nitro");
    expect(planStatus(currentNitroPlan({ premium_type: 3 }))).toBe("Current Plan: Nitro Basic");
  });

  it("does not assign a specific tier from a premium flag or an unrecognized tier", () => {
    expect(planStatus(currentNitroPlan({ premium: true }))).toBe("Subscribed");
    expect(planStatus(currentNitroPlan({ premium_type: 4 }))).toBe("Subscribed");
  });

  it("respects explicit tier removal even with a stale premium flag", () => {
    expect(planStatus(currentNitroPlan({ premium_type: 0, premium: true }))).toBeNull();
    expect(planStatus(currentNitroPlan(undefined))).toBeNull();
  });
});
