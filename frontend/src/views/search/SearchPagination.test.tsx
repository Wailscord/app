import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { PageLimitWarning, SearchPagination } from "./SearchPagination";

function render(page: number, total: number) {
  return renderToStaticMarkup(<>
    <PageLimitWarning page={page} total={total} />
    <SearchPagination page={page} total={total} busy={false} change={() => { throw new Error("Unexpected navigation"); }} />
  </>);
}

function labels(html: string) {
  return Array.from(html.matchAll(/aria-label="(Page \d+|Go to Page)"/g), (match) => match[1]);
}

test("search exposes partial pages and keeps both ends reachable from a middle page", () => {
  expect(render(0, 25)).toBe("");
  expect(labels(render(0, 26))).toEqual(["Page 1", "Page 2"]);
  expect(labels(render(0, 201))).toEqual(["Page 1", "Page 2", "Page 3", "Go to Page", "Page 9"]);
  const middle = render(4, 201);
  expect(labels(middle)).toEqual(["Page 1", "Go to Page", "Page 5", "Go to Page", "Page 9"]);
  expect(middle).toMatch(/aria-current="page"[^>]*>5</);
  expect(labels(render(8, 201))).toEqual(["Page 1", "Go to Page", "Page 7", "Page 8", "Page 9"]);
});

test("the last searchable offset is 9975 and the truncation warning only appears when needed", () => {
  expect(render(399, 10_000)).not.toContain('role="status"');
  expect(render(398, 10_001)).not.toContain('role="status"');
  const capped = render(399, 10_001);
  expect(capped).toContain("400 pages of results");
  expect(labels(capped).at(-1)).toBe("Page 400");
  const next = capped.match(/<button\b[^>]*aria-label="Next"[^>]*>/)?.[0];
  expect(next).toContain("disabled");
});
