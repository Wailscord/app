import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { InviteRoles } from "./InviteRoles";

test("grants sort by decreasing rank, then increasing snowflake without rounding or changing the invite", () => {
  const roles = [
    { id: "9", name: "Visitor", position: 1, color: 0 },
    { id: "1000000000000000001", name: "Newer", position: 3, color: 0 },
    { id: "1000000000000000000", name: "Older", position: 3, color: 0x102030 },
  ];
  Object.freeze(roles);
  const html = renderToStaticMarkup(<InviteRoles roles={roles} />);
  expect(html).toMatch(/Older.*Newer.*Visitor/);
  expect(html).toContain('aria-label="Roles"');
  expect(html).toContain("#102030");
  expect(html).not.toContain("<button");
});

test("an invite with no granted roles omits the section rather than suggesting a grant", () => {
  expect(renderToStaticMarkup(<InviteRoles roles={null} />)).toBe("");
  expect(renderToStaticMarkup(<InviteRoles roles={[]} />)).toBe("");
});
