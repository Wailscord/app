import { expect, test } from "vitest";
import { testModePath } from "./testMode";

const root = "/settings/advanced/activate-application-test-mode";

test("Test Mode links strip untrusted launch and redirect arguments, even alongside the profile opt-in", () => {
  const path = `${root}?applicationId=9999999999999999999`;
  expect(testModePath(`${path}&openGameProfile=true&originURL=https://example.org#other`)).toBe(`${path}&openGameProfile=true`);
  expect(testModePath(`${path}&openGameProfile=true&openGameProfile=false`)).toBe(path);
  expect(testModePath(`${path}&openGameProfile=1&redirect=/shop`)).toBe(path);
  expect(testModePath(`${path}#openGameProfile=true`)).toBe(path);
});

test("only an exact local Test Mode route with a single valid ID can be forwarded", () => {
  for (const path of [
    root, `${root}#?applicationId=1`, `${root}?applicationId=1&%61pplicationId=1`, `${root}?applicationId=1%262`,
    `${root}/other?applicationId=1`, `${root}?applicationId=0001`, `${root}?applicationId=10000000000000000000`,
    `https://example.org${root}?applicationId=1`, `//example.org${root}?applicationId=1`, `/shop?url=${root}?applicationId=1`,
  ]) expect(testModePath(path)).toBeUndefined();
});
