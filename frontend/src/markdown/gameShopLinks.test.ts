import { messageLinks } from "@/views/chat/message/markup";
import { expect, test, vi } from "vitest";
import { parseMessage } from ".";
import { gameShopLinks } from "./gameShopLinks";
import { appDestination, destination } from "./links";

vi.mock("@/platform/native", () => ({ DiscordService: {}, proxied: (url: string) => url }));

const app = "https://discord.com/shop?tab=game-shops&applicationId=10";
const direct = "https://discord.com/game-shop/10";
const channel = "https://discord.com/channels/10/game-shop";
const cards = (content: string) => gameShopLinks(parseMessage(content));

test("single SKUs take priority and repeated lists keep the first six distinct snowflakes in order", () => {
  expect(cards(`${app}&skuIds=1,2&skuId=3&skuIds=4`)).toEqual([{ applicationId: "10", skuIds: ["3"] }]);
  expect(cards(`${app}&skuIds=0,01,1%2C2,,3&skuIds=1,4,18446744073709551616,5,18446744073709551615,7`))
    .toEqual([{ applicationId: "10", skuIds: ["1", "2", "3", "4", "5", "18446744073709551615"] }]);
  expect(cards(`${direct}/3/lantern?skuIds=4,5`)).toEqual([{ guildId: "10", skuIds: ["3"] }]);
});

test("only item shares embed, and only the channel form needs a page", () => {
  expect(cards(`${app} ${direct} ${direct}?skuId=42 ${channel}?skuIds=42 ${channel}/2`)).toBeUndefined();
  expect(cards(`${direct}?skuIds=42 ${channel}/0?skuIds=3&skuIds=5 ${channel}/2/8/lantern/`)).toEqual([
    { guildId: "10", skuIds: ["42"] }, { guildId: "10", skuIds: ["3", "5"] }, { guildId: "10", skuIds: ["8"] },
  ]);
});

test("ambiguous scopes, invalid IDs and invalid singular overrides cannot select a product", () => {
  for (const url of [
    `${app}&applicationId=11&skuId=2`, `${app}&guildId=10&skuId=2`, `${app}&tab=orbs&skuId=2`,
    `${app}&skuId=2&skuId=3`, `${app}&skuId=0&skuIds=3`, `${app}&skuIds=01,0,-1,1.5,18446744073709551616`,
    `${direct}/2?applicationId=10`, `${channel}/1/2?guildId=11`, `${channel}/2/0?skuIds=3`,
    "https://discord.com/shop?tab=game-shops&applicationId=01&skuIds=2", "https://discord.com/shop?applicationId=1&skuId=2",
    "https://discord.com/shop?tab=orbs&applicationId=1&skuId=2", "https://discord.com/shop?tab=game-shops&guildId=10&skuId=2",
  ]) expect(cards(url), url).toBeUndefined();
});

test("only actual, unsuppressed link destinations generate cards, including inside list spoilers", () => {
  const nodes = parseMessage([
    `<${direct}/1> [gift](<${direct}/2>)`, `\`${direct}/3\``, `\`\`\`\n${direct}/4\n\`\`\``,
    "[discord.com/game-shop/10/5](https://example.org)", `\\${direct}/6`, "https\\://discord.com/game-shop/10/7",
    "discord.com/game-shop/10/8", `- ||[discord.com/game-shop/10/9](${app}&skuId=11)||`, `- **${direct}/12**`,
  ].join("\n"));
  expect(gameShopLinks(nodes)).toEqual([{ applicationId: "10", skuIds: ["11"] }, { guildId: "10", skuIds: ["12"] }]);
  expect(messageLinks(nodes, false).spoiler).toBe(true);
  expect(parseMessage(`<${direct}/1> [gift](<${direct}/2> "Label")`)).toMatchObject([
    { type: "link", target: `${direct}/1` }, { type: "text" }, { type: "link", target: `${direct}/2`, title: "Label", masked: true },
  ]);
});

test("deduplication uses shop scope and selected items, not the slug, page or tracking data", () => {
  const items = Array.from({ length: 11 }, (_, i) => String(i + 1));
  const urls = items.flatMap((id) => [`${direct}/${id}/one`, `${channel}/1/${id}/two?ref=chat`, `${direct}?skuIds=${id}`]);
  expect(cards([`${app}&skuId=1`, ...urls].join(" "))).toEqual([
    { applicationId: "10", skuIds: ["1"] }, ...items.slice(0, 9).map((id) => ({ guildId: "10", skuIds: [id] })),
  ]);
});

test.each([
  ["game-shop/10", ""], ["game-shop/10/42/lantern/?install=true#x", "&skuId=42"],
  ["game-shop/10?skuIds=42", "&skuId=42"], ["channels/10/game-shop/", ""],
  ["channels/10/game-shop/0/42", "&pageIndex=0&skuId=42"], ["channels/10/game-shop/3?skuIds=1,2", "&pageIndex=3"],
  ["channels/10/game-shop/3?skuIds=42&skuIds=42", "&pageIndex=3&skuId=42"],
])("guild navigation keeps only page and single-item view state: %s", (path, suffix) => {
  const target = { kind: "page", path: `/shop?tab=game-shops&guildId=10${suffix}` };
  expect(appDestination(`/${path}`)).toEqual(target);
  for (const prefix of ["https://discord.com/", "http://ptb.discord.com/", "discord://-/", "discord://"]) {
    expect(destination(prefix + path)).toEqual(target);
  }
});

test("noncanonical routes cannot become native shop pages or item cards", () => {
  for (const path of ["game-shop/0/1", "game-shop/01/2", "game-shop/1/18446744073709551616", "game-shop/1/2/x/y",
    "game-shop/1/2//", "game-shop/1/2/x%2Fy", "channels/1/game-shop/-1/2", "channels/1/game-shop/3/04",
    "channels/1/game-shop/2/3/slug/other", "ignored/../game-shop/1/2", "ignored/%2E%2e/game-shop/1/2"]) {
    expect(destination(`discord://-/${path}`), path).toBeUndefined();
    expect(cards(`https://discord.com/${path}`), path).toBeUndefined();
  }
});

test("spoofs, credentials, nonstandard ports, path escapes and native commands never generate cards", () => {
  for (const host of ["discord.com.example", "evil.discord.com", "discord.gg", "constructor", "discord.com:8888", "user@discord.com", "discord.com@other.example"]) {
    const url = `https://${host}/game-shop/1/2`;
    expect(destination(url)?.kind, url).not.toBe("page");
    expect(cards(`${url} https://${host}/shop?tab=game-shops&applicationId=1&skuId=2`), host).toBeUndefined();
  }
  expect(cards("https://discord.com\\game-shop\\1\\2 [shop](discord://-/game-shop/1/2) [shop](ftp://discord.com/game-shop/1/2)")).toBeUndefined();
  expect(cards("[lamp](http://canary.discord.com/game-shop/1/2) https://www.discordapp.com/game-shop/1/3"))
    .toEqual([{ guildId: "1", skuIds: ["2"] }, { guildId: "1", skuIds: ["3"] }]);
});
