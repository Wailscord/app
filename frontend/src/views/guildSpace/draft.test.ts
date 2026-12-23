import { expect, test } from "vitest";
import type { GuildSpace, GuildSpaceCatalogEntry, GuildSpaceWidget } from "@/discord/guildSpace";
import { availableCatalog, hasDraftChanges, moveWidget, normalizeWidgets, serializeGuildSpace, widgetVisible } from "./draft";

const widget = (id: string, type = "image_text", column = 0, order = 0): GuildSpaceWidget => ({
  id, type, config: { type, title: null, text: "hello", image_hash: "old" },
  position: { column, order }, requires_hydration: false,
});
const catalog: GuildSpaceCatalogEntry[] = [
  { type: "image_text", name: "Text", max_instances: 2, locked: true, boost_price: 8, powerup_sku_id: "sku" },
  { type: "future", name: "Future", max_instances: 1 },
];
test("saving excludes image hashes and local ids while retaining unknown widget config and explicit removal", () => {
  const future = { ...widget("server:1", "future"), config: { type: "future", custom: { enabled: true } } };
  const space: GuildSpace = { guild_id: "g", channel_id: "hidden", header: { custom_banner_hash: "hash", custom_banner: null },
    widgets: [{ ...widget("draft:5"), config: { type: "image_text", title: null, text: "hello", image_hash: "old", image: null } }, future] };
  expect(serializeGuildSpace(space)).toEqual({ header: { custom_banner: null }, widgets: [
    { type: "image_text", position: { column: 0, order: 0 }, config: { type: "image_text", text: "hello", title: null, image: null } },
    { id: "server:1", type: "future", position: { column: 0, order: 0 }, config: { type: "future", custom: { enabled: true } } },
  ] });
  space.header = { custom_banner_hash: "hash" };
  expect(serializeGuildSpace(space).header).toEqual({});
});
test("saving identical config fields in a different property order does not create unsaved changes", () => {
  const initial: GuildSpace = { guild_id: "g", header: { custom_banner_hash: null }, widgets: [widget("saved")] };
  const draft: GuildSpace = { ...initial, widgets: [{ ...initial.widgets[0], config: { image_hash: "old", text: "hello", title: null, type: "image_text" } }] };
  expect(hasDraftChanges(initial, draft)).toBe(false);
  draft.widgets[0] = { ...draft.widgets[0], config: { ...draft.widgets[0].config, image: null } };
  expect(hasDraftChanges(initial, draft)).toBe(true);
});
test("moving across columns retains unknown widgets and densely renumbers each column", () => {
  const result = moveWidget([widget("a", "image_text", 0, 5), widget("unknown", "future", 0, 10), widget("b", "whiteboard", 1, 4)], "a", 1, 50);
  expect(result.map(({ id, position }) => ({ id, position }))).toEqual([
    { id: "unknown", position: { column: 0, order: 0 } },
    { id: "b", position: { column: 1, order: 0 } },
    { id: "a", position: { column: 1, order: 1 } },
  ]);
  expect(normalizeWidgets([widget("a", "image_text", 99, 10)])[0].position).toEqual({ column: 0, order: 0 });
});
test("catalog limits count all widgets and do not prohibit locked additions", () => {
  expect(availableCatalog(catalog, [widget("a")])).toEqual(catalog);
  expect(availableCatalog(catalog, [widget("a"), widget("b"), widget("c", "future")])).toEqual([]);
});
test("managers see locked widgets while viewers only see resolved or unlocked widgets", () => {
  const locked = { ...widget("a"), locked: true };
  expect(widgetVisible(locked, true, new Set(), catalog)).toBe(true);
  expect(widgetVisible(locked, false, new Set(), catalog)).toBe(false);
  expect(widgetVisible(locked, false, new Set(["sku"]), catalog)).toBe(true);
  expect(widgetVisible(widget("a"), false, new Set(), catalog)).toBe(true);
});
