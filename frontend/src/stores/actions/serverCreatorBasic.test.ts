import { expect, test } from "vitest";
import type { Guild } from "@/discord/types";
import type { RoleListing } from "@/views/roleSubscriptions/data";
import { creatorValues, editCreatorValues, promoPageURL, validCreatorPatch, validTrailer } from "./serverCreatorBasic";

const guild: Guild = { id: "10", name: "Studio", icon: null, owner_id: "20", features: [], roles: [], emojis: [] };
const cover = { id: "101", application_id: "102" };
const tier: RoleListing = { id: "40", application_id: "102", name: "Member", description: "", published: true,
  role_id: "30", subscription_plans: [], role_benefits: { benefits: [] } };

test("the public link is a single Discord server path, never a URL from settings", () => {
  expect(promoPageURL("studio_Lounge-10")).toBe("https://discord.com/servers/studio_Lounge-10");
  for (const slug of [null, "", "..", "../login", "//host", "https://host", "a%2fb", "a\\b", "x?next=/", "a#b", "x\ny"]) {
    expect(promoPageURL(slug)).toBeUndefined();
  }
});

test("teasers support bare, mobile and embedded YouTube forms and reject lookalike domains and short IDs", () => {
  for (const url of [null, "youtu.be/Xy-23_aBc90?t=1", "https://m.youtube.com/watch?list=abc&v=Xy-23_aBc90",
    "http://www.youtube.com/v/Xy-23_aBc90", "youtube.com/embed/Xy-23_aBc90", "youtube.com/watch?v=Xy-23_aBc90&list=1"]) {
    expect(validTrailer(url)).toBe(true);
  }
  for (const url of ["", "youtu.be/Xy-23_aBc9", "youtu.be/Xy-23_aBc90 extra", "https://youtube.com.example.com/watch?v=Xy-23_aBc90",
    "youtube.com/shorts/Xy-23_aBc90", "https://example.com@youtube.com/watch?v=Xy-23_aBc90", "javascript:youtu.be/Xy-23_aBc90"]) {
    expect(validTrailer(url)).toBe(false);
  }
});

test("only enabling requires a currently published tier, not disabling or editing an unpublished page", () => {
  const groups = [{ id: "50", subscription_listings: [{ ...tier, published: false }, { ...tier, soft_deleted: true }, { ...tier, archived: true }] }];
  expect(validCreatorPatch({ store_page_enabled: true }, {}, groups)).toBe(false);
  expect(validCreatorPatch({ store_page_enabled: false }, {}, groups)).toBe(true);
  expect(validCreatorPatch({ store_page_show_subscriber_count: true }, {}, [])).toBe(true);
  expect(validCreatorPatch({ store_page_enabled: true }, {}, [...groups, { id: "60", subscription_listings: [tier] }])).toBe(true);
});

test("reverting a color does not send omitted defaults or lose a deliberate trailer removal", () => {
  const saved = { store_page_trailer_url: "youtu.be/Xy-23_aBc90" };
  const base = creatorValues(saved, guild, undefined);
  const edits = editCreatorValues(base, { store_page_primary_color: 0xdb2389 }, { store_page_trailer_url: null });
  expect(editCreatorValues(base, edits, { store_page_primary_color: base.store_page_primary_color })).toEqual({ store_page_trailer_url: null });
  expect(validCreatorPatch({ store_page_primary_color: 0xabcdef }, saved, [])).toBe(false);
  expect(validCreatorPatch({ store_page_trailer_url: null }, { store_page_trailer_url: "bad" }, [])).toBe(true);
});

test("basic settings need both description and cover, and cannot modify server-managed fields", () => {
  const settings = { description: "Studio", cover_image_asset: cover };
  expect(validCreatorPatch({ server_shop_tab_order: 2 }, { description: "Studio" }, [])).toBe(false);
  expect(validCreatorPatch({ store_page_guild_products_default_sort: 4 }, settings, [])).toBe(true);
  expect(validCreatorPatch({ description: "x".repeat(1500) }, settings, [])).toBe(true);
  for (const patch of [{ description: "" }, { description: "x".repeat(1501) }, { cover_image: null },
    { cover_image: "data:image/svg+xml;base64,PHN2Zy8+" }, { store_page_guild_products_default_sort: 5 },
    { full_server_gate: 1 }, { server_shop_tab_order: 3 }, { store_page_slug: "other" }, { cover_image_asset: cover }]) {
    expect(validCreatorPatch(patch, settings, [])).toBe(false);
  }
});
