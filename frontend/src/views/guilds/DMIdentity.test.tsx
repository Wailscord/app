import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type { User } from "@/discord/types";
import { useLocalPrefs } from "@/views/settings/prefs";
import { DMIdentity, DMNameplate, useDMNameplateEligible } from "./DMIdentity";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, proxied: (url: string) => url }));

const guild = { identity_enabled: true, identity_guild_id: "42", tag: "SODA", badge: "guild-badge" };
const user: User = { id: "2", username: "Discord", discriminator: "0", avatar: null, global_name: null, primary_guild: guild };
const initial = { ...useLocalPrefs.getInitialState() };
afterEach(() => { Object.assign(useLocalPrefs.getInitialState(), initial); });

function identity(recipient: User, official = false, active = true) {
  return renderToStaticMarkup(<a href="/channels/@me/1"><DMIdentity name="Discord" user={recipient} muted={false} active={active} official={official} /></a>);
}

test("a server tag is noninteractive and disabling it removes the badge URL and accessible label", () => {
  const html = identity(user);
  expect(html).toContain("SODA");
  expect(html).toContain("/clan-badges/42/guild-badge");
  expect(html).not.toMatch(/<button|Official Discord Message/);
  expect(identity({ ...user, primary_guild: { ...guild, identity_enabled: false }, clan: guild })).not.toMatch(/SODA|guild-badge/);
  const official = identity(user, true);
  expect(official).toContain('aria-label="Official Discord Message"');
  expect(official).not.toMatch(/SODA|guild-badge/);
});

test("only the font remains at rest, and disabling styles removes both the font and color", () => {
  const styled = { ...user, display_name_styles: { font_id: 3, effect_id: 1, colors: [0xabcdef] } };
  expect(identity(styled)).toContain("#abcdef");
  const resting = identity(styled, false, false);
  expect(resting).toContain("Sakura");
  expect(resting).not.toContain("#abcdef");
  Object.assign(useLocalPrefs.getInitialState(), { displayNameStylesEnabled: false });
  expect(identity(styled)).not.toMatch(/Sakura|#abcdef/);
});

test("only an active, unexpired nameplate loads the SKU asset, never a supplied URL or label", () => {
  function Background({ recipient, active, animate }: { recipient: User; active: boolean; animate: boolean }) {
    const eligible = useDMNameplateEligible(recipient, active);
    return <DMNameplate user={recipient} active={eligible} animate={animate} />;
  }
  function art(sku_id: string, active: boolean, expires_at?: number, animate = false) {
    const nameplate = { sku_id, expires_at, asset: "https://untrusted.invalid", palette: "cobalt", label: "private label" };
    return renderToStaticMarkup(<Background recipient={{ ...user, collectibles: { nameplate } }} active={active} animate={animate} />);
  }
  expect(art("123", false)).toBe("");
  expect(art("123", true, 1)).toBe("");
  expect(art("123/../456", true)).toBe("");
  const html = art("123", true);
  expect(html).toContain("https://cdn.discordapp.com/media/v1/collectibles-shop/123/static");
  expect(html).not.toMatch(/untrusted|private label/);
  expect(art("123", true, undefined, true)).toContain("/collectibles-shop/123/animated");
  Object.assign(useLocalPrefs.getInitialState(), { highContrastMode: true });
  expect(art("123", true)).toBe("");
});
