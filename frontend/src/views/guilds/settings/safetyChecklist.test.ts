import { expect, test } from "vitest";
import { Trigger } from "@/stores/actions/autoModRules";
import { ruleTotals } from "./safetyChecklist";

test("AutoMod counts an empty slot per missing trigger, multiple keyword rules, and only supported triggers", () => {
  expect(ruleTotals([
    { trigger_type: Trigger.Keyword, enabled: true },
    { trigger_type: Trigger.Keyword, enabled: false },
    { trigger_type: Trigger.Mention, enabled: true },
    { trigger_type: 99, enabled: true },
  ])).toEqual({ enabled: 2, total: 6 });
});
