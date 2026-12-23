import { expect, test } from "vitest";
import { U } from "@/platform/mock/fixtures/users";
import { BanIndex } from "./useBanList";

test("removals and re-bans win over an earlier REST response even for the same ID", () => {
  const index = new BanIndex();
  const bans = [U.ada, U.otto, U.juno].map((user) => ({ user, reason: "Original" }));
  index.merge(bans);
  index.begin();
  index.update(U.ada, false);
  index.update(U.otto, false);
  index.update(U.otto, true);
  index.merge(bans);
  expect(index.users.has(U.ada.id)).toBe(false);
  expect(index.users.get(U.otto.id)?.reason).toBeNull();
  index.begin();
  index.merge([{ user: U.otto, reason: "Updated" }]);
  expect(index.users.get(U.otto.id)?.reason).toBe("Updated");
  expect(index.users.get(U.juno.id)?.reason).toBe("Original");
});
