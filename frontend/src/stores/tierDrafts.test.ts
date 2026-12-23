import { afterEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { fromTemplate, tierDraft, type TemplateChannel } from "./actions/serverCreatorTiersPolicy";
import { TIER_PREVIEW } from "./channel";
import { emit } from "./dispatcher";
import { draftChannels, keepTiers, openTiers, tiersComplete } from "./tierDrafts";

vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: {}, proxied: (url: string) => url }));
afterEach(() => emit("LOGOUT", null));

const lounge: TemplateChannel = { id: "90", type: ChannelType.GUILD_TEXT, name: "lounge", description: "Members only" };
const template = { name: "Gold", description: "Perks", image: "data:image/png;base64,", role_color: 1, price_tier: 499, channels: [lounge, { ...lounge, id: "91", name: "general" }], additional_perks: [] };

test("a preview adds only the channels that the server does not have yet", () => {
  const draft = fromTemplate(template, [{ id: "12", type: ChannelType.GUILD_TEXT, name: "general" }], 499);
  keepTiers("10", [{ key: "a", draft, dirty: true }]);
  expect(draftChannels("10")).toMatchObject([{ id: "90", guild_id: "10", name: "lounge", flags: TIER_PREVIEW }]);
  expect(draftChannels("11")).toEqual([]);
});

test("an empty tier blocks the preview, and signing out forgets unsaved tiers", () => {
  const filled = { key: "a", draft: fromTemplate(template, [], 499), dirty: true };
  keepTiers("10", [filled]);
  expect(tiersComplete("10")).toBe(true);
  keepTiers("10", [filled, { key: "b", draft: tierDraft(), dirty: true }]);
  expect(tiersComplete("10")).toBe(false);
  emit("LOGOUT", null);
  expect(openTiers("10")).toEqual([]);
});
