import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { alertHeading, takenActions } from "./autoModAlert";

const hook = (children: ReactNode) => children;
const heading = (fields: Record<string, string>) => renderToStaticMarkup(alertHeading(fields, "general", { channelHook: hook, integrationOwnerHook: () => "Ada" }));

test("the heading separates blocked and flagged messages, apps and quarantines", () => {
  const blocked = heading({ decision_outcome: "blocked" }), flagged = heading({ decision_outcome: "flagged" });
  expect(blocked).toMatch(/blocked/);
  expect(flagged).toMatch(/flagged/);
  expect(heading({ decision_outcome: "blocked", application_name: "Pixel" })).toContain("Pixel");
  expect(heading({ quarantine_user: "nickname", quarantine_user_action: "quarantine_user", quarantine_event: "guild_join" })).not.toMatch(/general/);
});

test("earlier moderator actions list the newest type first and ignore broken data", () => {
  const actions = { 1: { actor: "5", ts: "a" }, 3: { actor: "6", ts: "b" } };
  expect(takenActions(JSON.stringify({ actions }))?.map(({ type }) => type)).toEqual([3, 1]);
  expect(takenActions("{")).toBeUndefined();
});
