import { afterEach, expect, test, vi } from "vitest";
import { ChannelType, type Sticker } from "@/discord/types";
import { STICKER_PACKS } from "@/platform/mock/fixtures/expression";
import { ME, U } from "@/platform/mock/fixtures/users";
import { DiscordService } from "@/platform/native";
import { fetchStickerPacks, stickerCatalogComplete } from "@/stores/actions/composer";
import { emit } from "@/stores/dispatcher";
import { canSendSticker, knownSticker, stickerAvailability } from "@/stores/stickerAccess";
import { searchStickers, type StickerSection } from "./stickers";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, proxied: (s: string) => s }));
const dm = { id: "301", type: ChannelType.DM, recipient_ids: [U.ada.id] };
const hi: Sticker = { id: "110", type: 2, guild_id: "100", name: "Hello", tags: "wave", available: true, description: null, format_type: 1 };
const group: StickerSection = { kind: "guild", id: "100", name: "Art Club", stickers: [hi] };

function ready(premium = 0, mask?: string) {
  const user = { ...ME, premium_type: premium, perks: mask === undefined ? undefined : { active_perks_bitmask: [mask] } };
  emit("READY", { user, guilds: [{ id: group.id, name: group.name, stickers: group.stickers, members: [{ user, roles: [] }] }],
    private_channels: [dm], users: [U.ada] });
}

afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("joined guild stickers distinguish explicit grants, Nitro, Basic and Classic and stop working after a block or departure", () => {
  const status = () => stickerAvailability(dm.id, hi);
  ready(1);
  expect(status()).toBe("nitro");
  ready(3);
  expect(status()).toBe("ready");
  ready(2, "0");
  expect(status()).toBe("nitro");
  ready(2, "18446744073709551624");
  expect(status()).toBe("nitro");
  ready(0, "8");
  expect(status()).toBe("ready");
  expect(stickerAvailability(dm.id, { ...hi })).toBe("unavailable");
  emit("RELATIONSHIP_ADD", { user: U.ada, type: 2, id: U.ada.id });
  expect(status()).toBe("unavailable");
  ready(2);
  emit("GUILD_MEMBER_REMOVE", { guild_id: group.id, user: ME });
  expect(knownSticker(hi.id)).toBeUndefined();
  expect(status()).toBe("unavailable");
});

test("only a current listed standard pack can grant stickers, never a partial duplicate, forged source or stale selection", async () => {
  ready();
  const pack = STICKER_PACKS[0];
  const sticker = pack.stickers[0];
  const other = { ...sticker, id: "410", guild_id: "100" };
  const copy = { ...pack, stickers: [{ ...sticker, id: "420" }] };
  expect(canSendSticker(dm.id, sticker)).toBe(false);
  vi.mocked(DiscordService.request).mockResolvedValueOnce({ status: 200, body: {
    sticker_packs: [{ ...pack, stickers: [sticker, other] }, copy],
  } });
  await fetchStickerPacks();
  expect(stickerCatalogComplete()).toBe(false);
  expect(canSendSticker(dm.id, sticker)).toBe(true);
  expect(canSendSticker(dm.id, other)).toBe(false);
  expect(knownSticker("420")).toBeUndefined();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "another" });
  expect(canSendSticker(dm.id, sticker)).toBe(false);
});

test("search uses source names and correlated emoji, excludes locked hits from suggestions and weights recent use", () => {
  const other = { ...hi, id: "120", name: "Hello there", tags: "smile" };
  const locked = { ...group, locked: true };
  expect(searchStickers([locked], "art")).toEqual([]);
  expect(searchStickers([locked], "club", undefined, true)[0].sticker).toBe(hi);
  expect(searchStickers([group], "\u{1f44b}")[0].sticker).toBe(hi);
  const sections = [{ ...group, stickers: [other, hi] }];
  expect(searchStickers(sections, "HELLO").map(({ sticker }) => sticker)).toEqual([hi, other]);
  const now = String(Date.now());
  const usage = { [other.id]: { recentUses: [now, now, now], totalUses: 3 } };
  expect(searchStickers(sections, "hello", usage)[0].sticker).toBe(other);
});
