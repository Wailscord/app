import { expect, test } from "vitest";
import { parseMessage } from "@/markdown";
import { messageLinks } from "./markup";

const links = (text: string) => messageLinks(parseMessage(text), true).socialLinks;
const ticket = `${"a".repeat(20)}.${"b".repeat(20)}`;

test("project links keep their ticket and need a full app id, a slug and Discord's domains", () => {
  const app = "1400000000000000651";
  expect(links(`https://conjure.town/${app}/sketch-pad and https://www.conjure.city/${app}/sketch-pad/${ticket}`)).toEqual([
    { applicationId: app, href: `https://conjure.town/${app}/sketch-pad` },
    { applicationId: app, href: `https://www.conjure.city/${app}/sketch-pad/${ticket}`, ticket },
  ]);
  for (const bad of [`https://conjure.town/${app}`, `https://conjure.town/12/sketch`, `https://conjure.town.example/${app}/sketch`,
    `https://conjure.town/${app}/Sketch`, `https://conjure.town/${app}/sketch/short.ticket`]) expect(links(bad)).toBeUndefined();
});

test("organization invites are read only from Discord's own hosts", () => {
  expect(links("https://discord.com/game-organizations/invite/North_1-a")).toEqual([{ organization: "North_1-a" }]);
  for (const bad of ["https://example.com/game-organizations/invite/north", "https://discord.com/game-organizations/invite/a/b"]) {
    expect(links(bad)).toBeUndefined();
  }
});
