import { beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { DiscordService } from "@/platform/native";
import { emit } from "../index";
import { addToHub, ALL_CATEGORIES, hubSections, loadHubDirectory, type HubEntry } from "./hubDirectory";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: { request }, proxied: (url: string) => url }));

beforeEach(() => {
  request.mockReset();
  emit("READY", { user: { id: "1" }, private_channels: [], guilds: [{ id: "100", name: "Hub", owner_id: "2", features: ["HUB"],
    roles: [{ id: "100", permissions: "3072" }], channels: [{ id: "101", type: ChannelType.GUILD_DIRECTORY, name: "directory" }] }] });
});

const entry = (guildId: string, members: number, featured: boolean, createdAt: string, category = 1) =>
  ({ guildId, members, featured, createdAt, category }) as HubEntry;

test("home shows the newest featured servers once and the rest by size", () => {
  const entries = new Map([entry("1", 5, true, "2024-01-01"), entry("2", 50, false, "2024-01-02"), entry("3", 9, true, "2024-02-01"), entry("4", 80, false, "2023-01-01", 2)]
    .map((item) => [item.guildId, item]));
  const ids = (list: HubEntry[]) => list.map(({ guildId }) => guildId);
  const home = hubSections({ entries, category: ALL_CATEGORIES });
  expect([ids(home.newest), ids(home.rest)]).toEqual([["3", "1"], ["4", "2"]]);
  expect(ids(hubSections({ entries, category: 1 }).rest)).toEqual(["2", "3", "1"]);
});

test("a listing is sent with its description and category", async () => {
  request.mockResolvedValue({ status: 201, body: { type: 0, directory_channel_id: "101", entity_id: "7", created_at: "2024-01-01", primary_category_id: 3, guild: { name: "Club" } } });
  await addToHub("101", "7", "Chess", 3);
  expect(vi.mocked(DiscordService.request).mock.calls[0]).toEqual(expect.arrayContaining(["POST", "/channels/101/directory-entry/7", { description: "Chess", primary_category_id: 3 }]));
});

test("a failed directory load is reported", async () => {
  request.mockRejectedValue(new Error("offline"));
  await expect(loadHubDirectory("101")).rejects.toThrow("offline");
});
