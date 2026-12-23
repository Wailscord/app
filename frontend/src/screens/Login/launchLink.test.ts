import { expect, test } from "vitest";
import { readLaunch } from "./LaunchLink";

test("only a refusal of the invite or gift itself replaces the login form", () => {
  expect(readLaunch({ kind: "invite", code: "abc", refused: 404 })).toEqual({ kind: "unusable", link: "invite" });
  expect(readLaunch({ kind: "invite", code: "abc", refused: 403 })).toEqual({ kind: "unusable", link: "banned" });
  expect(readLaunch({ kind: "gift", code: "abc", refused: 404 })).toEqual({ kind: "unusable", link: "gift" });
  expect(readLaunch({ kind: "invite", code: "abc", refused: 429 })).toBeNull();
  expect(readLaunch({ kind: "gift", code: "abc", refused: 503 })).toBeNull();
  expect(readLaunch({ kind: "gift", code: "abc", data: { code: "other" } })).toEqual({ kind: "unusable", link: "gift" });
});
