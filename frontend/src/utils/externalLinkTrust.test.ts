import { beforeEach, expect, test, vi } from "vitest";
import { isTrustedExternalLink } from "./externalLinkTrust";

const preferences = vi.hoisted(() => ({ origins: vi.fn<(account: string) => string[]>(), protocols: vi.fn<(account: string) => string[]>() }));
vi.mock("@/markdown/links", () => ({ trustedOrigins: preferences.origins, trustedProtocols: preferences.protocols }));
beforeEach(() => {
  preferences.origins.mockReset().mockReturnValue([]);
  preferences.protocols.mockReset().mockReturnValue([]);
});

test("native account entrypoints are exact URLs rather than trust for their whole domain", () => {
  expect(isTrustedExternalLink(new URL("https://account.battle.net/connections/discord"), "account")).toBe(true);
  expect(isTrustedExternalLink(new URL("https://account.battle.net/connections/discord?next=other"), "account")).toBe(false);
  expect(isTrustedExternalLink(new URL("https://account.battle.net/unrelated"), "account")).toBe(false);
  expect(isTrustedExternalLink(new URL("https://account.battle.net.evil/connections/discord"), "account")).toBe(false);
});

test("built-in domains respect native hostname boundaries and reject unknown protocols", () => {
  for (const href of ["https://support.discord.com/article", "http://discord.gg/example", "https://open.spotify.com/track/example"]) {
    expect(isTrustedExternalLink(new URL(href), "account")).toBe(true);
  }
  for (const href of ["https://discord.com.evil/", "https://evildiscord.com/", "https://open.spotify.com.evil/", "javascript://discord.com/test", "custom://discord.com/", "https://user@discord.com/"]) {
    expect(isTrustedExternalLink(new URL(href), "account")).toBe(false);
  }
});

test("protocol trust is explicit, exact and account-scoped", () => {
  preferences.protocols.mockImplementation((account) => account === "first" ? ["steam:"] : []);
  expect(isTrustedExternalLink(new URL("steam://run/123"), "first")).toBe(true);
  expect(isTrustedExternalLink(new URL("steam://run/123"), "second")).toBe(false);
  expect(isTrustedExternalLink(new URL("steam-other://run/123"), "first")).toBe(false);
  expect(isTrustedExternalLink(new URL("https://steam/run/123"), "first")).toBe(false);
});

test("Conjure trust requires its native HTTPS application path", () => {
  expect(isTrustedExternalLink(new URL("https://conjure.city/12345678901234567/a-game"), "account")).toBe(true);
  for (const href of ["http://conjure.city/12345678901234567/a-game", "https://www.conjure.city/12345678901234567/a-game", "https://conjure.city/123/a-game", "https://conjure.city/12345678901234567/UPPER", "https://conjure.city/unrelated"]) {
    expect(isTrustedExternalLink(new URL(href), "account")).toBe(false);
  }
});

test("remembered trust follows the account and hostname without trusting suffixes or protocols", () => {
  preferences.origins.mockImplementation((account) => account === "first" ? ["malformed", "https://game.example:443", "custom://other.example"] : []);
  expect(isTrustedExternalLink(new URL("http://game.example:8080/link"), "first")).toBe(true);
  expect(isTrustedExternalLink(new URL("https://game.example/link"), "second")).toBe(false);
  expect(isTrustedExternalLink(new URL("https://game.example.evil/link"), "first")).toBe(false);
  expect(isTrustedExternalLink(new URL("custom://game.example/link"), "first")).toBe(false);
  expect(isTrustedExternalLink(new URL("https://other.example/link"), "first")).toBe(false);
});
