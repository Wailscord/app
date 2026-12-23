import { expect, test } from "vitest";
import { expiredApps, type GuildEntitlement } from "./expiredSubscriptions";

const now = Date.parse("2026-12-20T12:00:00Z"), DAY = 86_400_000;
const grant = (id: string, days: number, more: Partial<GuildEntitlement> = {}): GuildEntitlement => ({
  application_id: id, application: { id, name: `App ${id}` }, sku: { available: true }, ends_at: new Date(now + days * DAY).toISOString(), ...more });

test("names an app once after its subscription ended", () => {
  expect(expiredApps([grant("1", -3), grant("1", -9), grant("2", -1)], 0, now)).toEqual(["App 1", "App 2"]);
});
test("a renewed, old, withdrawn or dismissed subscription stays quiet", () => {
  expect(expiredApps([grant("1", -3), grant("1", 20)], 0, now)).toEqual([]);
  expect(expiredApps([grant("1", -31)], 0, now)).toEqual([]);
  expect(expiredApps([grant("1", -3, { sku: { available: false } })], 0, now)).toEqual([]);
  expect(expiredApps([grant("1", -3)], now - 2 * DAY, now)).toEqual([]);
  expect(expiredApps([grant("1", -3)], now - 4 * DAY, now)).toEqual(["App 1"]);
});
