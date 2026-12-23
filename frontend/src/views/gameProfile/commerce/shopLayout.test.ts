import { expect, it } from "vitest";
import { readShopLayout } from "./ShopLayout";
import { layoutText, readAssets } from "./ShopLayoutBlocks";

it("reads a server layout and keeps the request parameters of a nested one as sent", () => {
  const grid = (block: object) => ({ id: "layout", children: [{ block: "Grid", columns: 2, pagination_options: { per_page: 4 }, children: block }] });
  expect(readShopLayout(grid({ block: "SkuList", sku_ids: ["1"] }))).toEqual([{ block: "Grid", props: { columns: 2, paginationOptions: { perPage: 4 } },
    children: [{ block: "SkuList", props: { skuIds: ["1"] }, children: [] }] }]);
  expect(readShopLayout(grid({ block: "SubTemplate", template_id: "2", request_params: { application_id: "3" } }))[0])
    .toMatchObject({ children: [{ props: { templateId: "2", requestParams: { application_id: "3" } } }] });
  expect(() => readShopLayout({ id: "layout", children: [] })).toThrow();
});

it("translates only the names the server is allowed to send", () => {
  expect(layoutText("TAKE_ME_THERE")).not.toBe("TAKE_ME_THERE");
  expect(layoutText("constructor")).toBe("constructor");
});

it("picks the themed picture and keeps its description and fallbacks", () => {
  const src = { light: "https://a/light.png", dark: "https://a/dark.png" };
  expect(readAssets([{ src, alt: "Banner" }, "https://a/next.png"], "light")).toEqual([
    { src: "https://a/light.png", alt: "Banner" }, { src: "https://a/next.png", alt: "" }]);
  expect(readAssets(null, "dark")).toEqual([]);
});
