import { expect, test } from "vitest";
import { gameShopTarget } from "./gameShopTarget";

const shop = "?tab=game-shops&applicationId=123";
test("shared SKU links open individual products, not arbitrary lists of products", () => {
  expect(gameShopTarget(`${shop}&skuIds=222`)).toEqual({ applicationId: "123", pageIndex: 0, skuId: "222" });
  expect(gameShopTarget(`${shop}&pageIndex=2&skuId=222&slug=lantern`)).toEqual({ applicationId: "123", pageIndex: 2, skuId: "222" });
  expect(gameShopTarget(`${shop}&skuIds=222&skuId=223`)?.skuId).toBe("223");
  expect(gameShopTarget(`${shop}&skuIds=222%2C222`)?.skuId).toBe("222");
  expect(gameShopTarget("?tab=game-shops&guildId=789&pageIndex=1&skuId=222")).toEqual({ guildId: "789", pageIndex: 1, skuId: "222" });
  for (const suffix of ["&skuIds=222%2C223", "&skuIds=0", "&skuIds=1%2F2", "&pageIndex=-1"]) {
    expect(gameShopTarget(shop + suffix)).toEqual({ applicationId: "123", pageIndex: 0, skuId: undefined });
  }
});

test.each(["?tab=orbs&applicationId=123", "?tab=game-shops", "?tab=game-shops&applicationId=00", `${shop}&applicationId=123`, `${shop}&guildId=789`,
  "?tab=game-shops&guildId=123&guildId=789", `${shop}&tab=orbs`, `${shop}%2Fother`])("does not route an unrelated or ambiguous shop URL %s", (search) => {
  expect(gameShopTarget(search)).toBeUndefined();
});
