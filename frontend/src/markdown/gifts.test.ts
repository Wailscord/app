import { expect, test } from "vitest";
import { giftCode, messageGiftCodes, messageGiftLinks } from "./gifts";

const codes = (content: string) => messageGiftCodes({ content, type: 0, embeds: [] });
const url = "https://discord.gift/Snow-Flake";

test("deduplicates case-sensitive codes and gives three direct gifts priority over promotion links", () => {
  expect(codes(`https://promos.discord.gg/OFFER ${url} discord.com/gifts/SnowFlake http://discordapp.com/gifts/snowflake`))
    .toEqual(["SnowFlake", "snowflake", "OFFER"]);
  expect(codes(`promos.discord.gg/?code=WAIT ${url} discord.gift/abc. [open](https://discord.gift/xyz) discord.gift/four`))
    .toEqual(["SnowFlake", "abc", "xyz"]);
  expect(codes("https://discord.com/billing/promotions?code=First https://promos.discord.gg/Second")).toEqual(["First", "Second"]);
  expect(messageGiftLinks({ content: `- ||discord.gift/Hidden||\n- ${url}`, type: 0, embeds: [] }))
    .toEqual({ codes: ["Hidden", "SnowFlake"], spoiler: true });
});

test("never derives a bearer code from a masked label, markup suppression, code, lookalike or nested origin", () => {
  for (const text of [`<${url}>`, `\`${url}\``, `\`\`\`\n${url}\n\`\`\``, `[${url}](https://example.com)`,
    "https://discord.gift.example.org/a", "https://user@discord.gift/a", "https://discord.gift:8443/a", "evil.discord.gift/b",
    "https://example.com/discord.gift/a", "https://discord.com/foo/../gifts/X", "https://discord.gift/%2FA",
    "discord.gift/---", "discord.gift/code?continue=elsewhere", "https://discord.gift/a/b", `discord.gift/${"x".repeat(129)}`]) {
    expect(codes(text), text).toBeUndefined();
  }
  expect(giftCode("https://discord.gift/ab\ncd")).toBeUndefined();
});

test("custom messages resolve only their single authentic gift embed, never a link inside its note", () => {
  const message = { type: 41, content: "https://discord.gift/Other", embeds: [{ type: "gift", url }] };
  expect(messageGiftCodes(message)).toEqual(["SnowFlake"]);
  expect(messageGiftCodes({ ...message, type: 0 })).toEqual(["Other"]);
  expect(messageGiftCodes({ ...message, embeds: [{ type: "gift", url: "https://elsewhere.test/discord.gift/code" }] })).toBeUndefined();
});
