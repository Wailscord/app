import { expect, test } from "vitest";
import { preorderDate } from "./preorder";

test("the exact local release time takes precedence over an approximate season", () => {
  const sku = { id: "1", preorder_approximate_release_date: "Summer" };
  expect(preorderDate({ ...sku, preorder_release_at: new Date(2030, 3, 5, 0, 30).toISOString() })).toBe("April 05");
  expect(preorderDate({ ...sku, preorder_release_at: "invalid" })).toBe("Summer");
  expect(preorderDate({ id: "1", preorder_release_at: "invalid" })).toBeUndefined();
});

test.each([
  ["2032-02-29", "February 29, 2032"], ["2030-07", "July 2030"], ["11-03", "November 03"],
  ["01", "January"], ["2032", "2032"], ["Q4 2031", "Q4 2031"], ["12-32", "12-32"],
  ["2029-02-29", "2029-02-29"], ["13", "13"], ["2030-1", "2030-1"],
])("release estimate %s keeps its published precision", (estimate, expected) => {
  expect(preorderDate({ id: "1", preorder_approximate_release_date: estimate })).toBe(expected);
});
