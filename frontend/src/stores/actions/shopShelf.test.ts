import { expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { fetchShelf, fetchShop } from "./shop";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

test("a shelf keeps the server order, shows one card per listing and skips items that are gone", async () => {
  service.request.mockImplementation(request);
  const { categories: [night, day] } = await fetchShop("catalog");
  const [first, second] = night.products[0].variants ?? [];
  if (!first || !second) throw new Error("Missing variants");
  const shelf = await fetchShelf([day.products[0].sku_id, "900", second.sku_id, first.sku_id], new AbortController().signal);
  expect(shelf.map(({ product, variantId }) => [product.name, variantId])).toEqual([
    [day.products[0].name, day.products[0].sku_id], [night.products[0].name, second.sku_id],
  ]);
});
