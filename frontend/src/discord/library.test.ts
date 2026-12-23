import { expect, test } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { entitled, isLibraryEntry, libraryItems, libraryKey, libraryName, linkedGame, LibraryFlag, type LibraryEntry, nextLibraryBoundary } from "./library";

const now = Date.UTC(2026, 9, 15), day = 86400_000;
const date = (delta: number) => new Date(now + delta).toISOString();
const grant = { type: 1, application_id: "10", sku_id: "20" };
const game: LibraryEntry = {
  application: { id: "10", name: "Pixel Foundry" }, branch_id: "10", created_at: date(-day),
  flags: 8, entitlements: [grant], sku: { id: "20" },
};
const preview: LibraryEntry = { ...game, branch_id: "11", branch: { id: "11", name: "Beta" }, entitlements: [{ ...grant, branches: ["11"] }] };
const view = { user: ME, hidden: false, streamer: false, filter: "", locale: "en-US", now,
  history: new Map<string, { playedAt: number }>(), sort: { column: "lastPlayed" as const, descending: false } };

test("a game shortcut cannot expose a hidden, preview, unowned or streamer-redacted branch", () => {
  const find = (row: LibraryEntry, streamer = false) => linkedGame(new Map([[libraryKey(row), row]]), "10", ME, streamer, now);
  expect(find(game)).toBe(game);
  expect(find(preview)).toBeUndefined();
  expect(find({ ...game, isTestMode: true })).toBeUndefined();
  expect(find({ ...game, flags: LibraryFlag.Hidden })).toBeUndefined();
  expect(find({ ...game, sku: { ...game.sku, preorder_release_at: date(day) } })).toBeUndefined();
  expect(find({ ...game, sku: { ...game.sku, preorder_approximate_release_date: "Fall" } })).toBeUndefined();
  const privateGame = { ...game, flags: LibraryFlag.Private };
  expect(find(privateGame)).toBe(privateGame);
  expect(find(privateGame, true)).toBeUndefined();
  expect(find({ ...game, entitlements: [{ ...grant, ends_at: date(0) }] })).toBeUndefined();
});

test("a shortcut needs one live production grant, independently of visibility", () => {
  const test = { ...grant, type: 4 }, spent = { ...grant, consumed: true };
  const row = { ...game, entitlements: [test, spent, { ...grant, ends_at: date(0) }] };
  const entries = new Map([[libraryKey(row), row]]);
  expect(libraryItems(entries.values(), view)[0].entry).toBe(row);
  expect(linkedGame(entries, "10", ME, false, now)).toBeUndefined();
  row.entitlements.push(grant);
  expect(linkedGame(entries, "10", ME, false, now)).toBe(row);
});

test("a master grant does not entitle non-master branches or override explicit restrictions", () => {
  expect(entitled(game, ME, now)).toBe(true);
  expect(entitled({ ...game, entitlements: [] }, ME, now)).toBe(false);
  expect(entitled({ ...game, entitlements: preview.entitlements }, ME, now)).toBe(false);
  expect(entitled({ ...preview, entitlements: game.entitlements }, ME, now)).toBe(false);
  expect(entitled({ ...preview, entitlements: [{ ...grant, branches: [] }] }, ME, now)).toBe(false);
  expect(entitled(preview, ME, now)).toBe(true);
  const scoped = { ...grant, user_id: ME.id, branches: [preview.branch_id] };
  expect(entitled({ ...preview, entitlements: [scoped] }, ME, now)).toBe(true);
  for (const change of [{ application_id: "2" }, { user_id: "4" }, { sku_id: "" }, { type: 0 }]) {
    expect(entitled({ ...preview, entitlements: [{ ...scoped, ...change }] }, ME, now)).toBe(false);
  }
});

test("test branches are visible without granting paid entitlement and still follow library privacy and history", () => {
  const entry: LibraryEntry = { ...preview, isTestMode: true, entitlements: [], flags: LibraryFlag.Private };
  expect(entitled(entry, ME, now)).toBe(false);
  expect(libraryItems([entry], { ...view, history: new Map([["10", { playedAt: now - day }]]) })).toEqual([
    { entry, lastPlayed: now - day, isNew: false },
  ]);
  expect(libraryItems([entry], { ...view, streamer: true })).toEqual([]);
  expect(libraryItems([{ ...entry, flags: LibraryFlag.Hidden }], view)).toEqual([]);
  expect(libraryItems([{ ...entry, flags: LibraryFlag.Hidden }], { ...view, hidden: true, filter: "absent" })[0].entry.branch_id).toBe("11");
});

test("server library DTOs cannot supply the client-only test grant", () => {
  for (const isTestMode of [true, "true", 1]) {
    expect(isLibraryEntry({ ...game, isTestMode } as LibraryEntry)).toBe(false);
  }
  expect(isLibraryEntry(game)).toBe(true);
});

test("only live grants count, start inclusive and end exclusive", () => {
  const invalid = [{ deleted: true }, { starts_at: date(1) }, { ends_at: date(0) }, { ends_at: "bad" },
    { type: 6, gifter_user_id: null }, { type: 6, gifter_id: "99" }, { type: 6, gifter_user_id: "0" }];
  const grants: NonNullable<LibraryEntry["entitlements"]> = invalid.map((fields) => ({ ...grant, ...fields }));
  expect(entitled({ ...game, entitlements: grants }, ME, now)).toBe(false);
  grants.push({ ...grant, type: 6, gifter_user_id: "99", starts_at: date(0), ends_at: date(1) });
  expect(entitled({ ...game, entitlements: grants }, ME, now)).toBe(true);
});

test("the Library wakes for upcoming grants and overlapping expirations without a gateway event", () => {
  const row = { ...game, entitlements: [
    { ...grant, deleted: true, ends_at: date(1) }, { ...grant, ends_at: "bad" },
    { ...grant, starts_at: date(-day), ends_at: date(20) }, { ...grant, starts_at: date(10), ends_at: date(30) },
  ] };
  expect(nextLibraryBoundary(row, now)).toBe(now + 10);
  expect(nextLibraryBoundary(row, now + 10)).toBe(now + 20);
  expect(nextLibraryBoundary(row, now + 20)).toBe(now + 30);
  expect(nextLibraryBoundary(row, now + 30)).toBe(Infinity);
  expect(libraryItems([row], { ...view, now: now + 29 })).toHaveLength(1);
  expect(libraryItems([row], { ...view, now: now + 30 })).toEqual([]);
});

test("premium grants use explicit perks before the Nitro tier and reject non-premium SKUs", () => {
  const premium = { ...game, entitlements: [{ ...grant, type: 2 }] };
  const nitro = { ...ME, premium_type: 2, perks: undefined };
  expect(entitled(premium, nitro, now)).toBe(true);
  expect(entitled({ ...premium, sku: { id: "20", premium: false } }, nitro, now)).toBe(false);
  expect(entitled(premium, { ...nitro, perks: { active_perks_bitmask: ["0"] } }, now)).toBe(false);
  expect(entitled(premium, { ...ME, premium_type: 0, perks: { active_perks_bitmask: [String(1n << 30n)] } }, now)).toBe(true);
});

test("name filtering uses a case-insensitive subsequence, never a branch suffix", () => {
  const entries = [game, preview];
  expect(libraryItems(entries, { ...view, filter: "PxFdY" }).map(({ entry }) => libraryName(entry))).toEqual(["Pixel Foundry", "Pixel Foundry (Beta)"]);
  expect(libraryItems(entries, { ...view, filter: "Beta" })).toEqual([]);
});

test("settings ignores the list filter, but private games stay redacted in streamer mode", () => {
  const entries = [{ ...game, flags: LibraryFlag.Private }, { ...preview, flags: LibraryFlag.Hidden | LibraryFlag.Private }];
  expect(libraryItems(entries, view).map((item) => item.entry.branch_id)).toEqual(["10"]);
  expect(libraryItems(entries, { ...view, filter: "none", hidden: true }).map((item) => item.entry.branch_id)).toEqual(["11"]);
  for (const hidden of [false, true]) expect(libraryItems(entries, { ...view, hidden, streamer: true })).toEqual([]);
});

test("new unplayed games precede recently played games, and platform ties use ascending names", () => {
  const another = (id: string, name: string): LibraryEntry => ({ ...game, application: { id, name }, branch_id: id,
    entitlements: [{ ...grant, application_id: id }], created_at: date(-7 * day) });
  const entries = [another("1", "Beacon"), another("2", "acorn"), game];
  const history = new Map([["2", { playedAt: now - day }]]);
  const ids = (options: Parameters<typeof libraryItems>[1]) => libraryItems(entries, options).map((item) => item.entry.branch_id);
  expect(ids({ ...view, history })).toEqual(["10", "2", "1"]);
  expect(ids({ ...view, history, sort: { column: "lastPlayed", descending: true } })).toEqual(["1", "2", "10"]);
  expect(ids({ ...view, history, sort: { column: "name", descending: true } })).toEqual(["10", "1", "2"]);
  expect(ids({ ...view, history, sort: { column: "platform", descending: true } })).toEqual(["2", "1", "10"]);
  expect(libraryItems([game], { ...view, history: undefined })[0]).toMatchObject({ isNew: false, lastPlayed: undefined });
});
