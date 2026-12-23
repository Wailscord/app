import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ProfileConnections } from "./ProfileConnections";
import { publicConnection } from "./publicConnection";

const github = { type: "github", id: "123", name: "wren-dev", verified: true };

function render(accounts?: unknown[]) {
  return renderToStaticMarkup(<ProfileConnections accounts={accounts} />);
}

test("omits the section when no public account can be shown", () => {
  expect(render()).toBe("");
  expect(render([
    null, 123, [], {}, ...["contacts", "unknown", "__proto__", "constructor", "toString"].map((type) => ({ ...github, type })),
    { ...github, visibility: 0 }, { ...github, visibility: "1" }, { ...github, hidden: true }, { ...github, revoked: true },
    { ...github, settings: { visibility: false } }, { ...github, id: null }, { ...github, name: "  " },
    { ...github, name: "\ud800" }, { ...github, name: "spoof\u202e" }, { ...github, name: ".." },
  ])).toBe("");
});

test("public accounts show verified status and an allowlisted link without exposing arbitrary provider fields", () => {
  const html = render([{ ...github, url: "https://bad.example/", icon: "https://bad.example/icon", metadata: {
    created_at: "2018-04-14T20:28:37", email: "secret@example.com",
  } }, { ...github, name: "duplicate" }]);
  expect(html).toContain("GitHub Logo");
  expect(html).toContain("Verified Connection");
  expect(html).toContain('href="https://github.com/wren-dev"');
  expect(html).toContain("Member since Apr 14, 2018");
  expect(html).not.toMatch(/bad\.example|secret@example\.com|duplicate/);
});

test("provider-specific public stats use localized labels and never expose hidden details", () => {
  const metadata = { total_karma: "4800", mod: "1", gold: "0", email: "secret@example.com", created_at: "2022-02-02T18:00:00" };
  const reddit = { ...github, type: "reddit", metadata };
  const html = render([reddit]);
  expect(html).toMatch(/4,800.*Karma.*Mod.*Member since/);
  expect(html).not.toMatch(/Gold|secret|total_karma/);
  for (const metadata_visibility of [0, false, "1", null]) {
    expect(render([{ ...reddit, metadata_visibility }])).not.toMatch(/Karma|Mod|4,800|Member since/);
  }
  expect(render([{ ...github, metadata }])).not.toMatch(/Karma|Mod|secret/);
});

test("zero counts, inventory labels, verified badges and percentages stay distinct", () => {
  const html = render([
    { ...github, type: "bluesky", metadata: { statuses_count: "0", followers_count: "1500000" } },
    { ...github, type: "steam", metadata: { game_count: "1", item_count_dota2: "2", item_count_tf2: "1" } },
    { ...github, type: "ebay", metadata: { positive_feedback_percentage: "99.5", top_rated_seller: "1" } },
    { ...github, type: "letterboxd", metadata: { watches: "2", films_in_diary_this_year: "1" } },
    { ...github, type: "tiktok", metadata: { likes_count: 7, following_count: 3, follower_count: 2 } },
    { ...github, type: "paypal", metadata: { verified: "1" } },
  ]);
  expect(html).toMatch(/0.*Posts.*1.5M.*Followers/);
  expect(html).toMatch(/1.*Game.*DOTA 2.*2.*items.*Team Fortress 2.*1.*item/);
  expect(html).toMatch(/99.5%.*Positive Ratings.*Top Rated Seller/);
  expect(html).toMatch(/Films Watched.*Film Logged This Year.*Following.*Likes.*Verified Bank Account/);
});

test("wrong types and out of range values cannot become public stats", () => {
  const html = render([
    { ...github, type: "twitter", metadata: { followers_count: "1e4", statuses_count: [], verified: true } },
    { ...github, type: "reddit", metadata: { total_karma: "9007199254740992", mod: true, gold: 1 } },
    { ...github, type: "steam", metadata: { game_count: false, item_count_tf2: -1, item_count_dota2: "" } },
    { ...github, type: "ebay", metadata: { positive_feedback_percentage: 101, top_rated_seller: "yes" } },
  ]);
  expect(html).not.toMatch(/Followers|Posts|Verified on Twitter|Karma|Gold|Mod|Game|items?|Ratings|Top Rated Seller/);
});

test("does not trust arbitrary origins, hidden metadata or truthy verification values", () => {
  const html = render([
    { type: "mastodon", id: "https://bad.example/", name: "mira", verified: "false" },
    { type: "domain", id: "bad.example", name: "site", metadata_visibility: 0, metadata: { created_at: "2020-04-14" } },
    { type: "xbox", id: "42", name: "player", metadata: { created_at: "invalid" } },
  ]);
  expect(html).toContain("mira");
  expect(html).toContain("player");
  expect(html).not.toMatch(/Verified Connection|Member since|Invalid Date|bad\.example|href=/);
});

test.each([
  ["github", "https://github.com/foo%2Fbar%3Fa%23b"],
  ["spotify", "https://open.spotify.com/user/id%2F%23%3F"],
  ["roblox", "https://roblox.com/users/id%2F%23%3F/profile"],
  ["youtube", "https://www.youtube.com/channel/id%2F%23%3F"],
  ["twitter", "https://x.com/foo%2Fbar%3Fa%23b"],
])("%s uses one encoded profile segment and the correct account field", (type, href) => {
  expect(publicConnection({ type, id: "id/#?", name: "foo/bar?a#b", visibility: 1 })?.href).toBe(href);
});
