import type { GuildSpace, GuildSpaceCatalogEntry, GuildSpaceWidget, GuildSpaceWidgetConfig } from "@/discord/guildSpace";
import { sameValue } from "@/utils/sameValue";

let nextWidget = 0;
export function normalizeWidgets(widgets: GuildSpaceWidget[]): GuildSpaceWidget[] {
  return [0, 1].flatMap((column) => widgets.filter((widget) => (widget.position.column === 1 ? 1 : 0) === column)
    .sort((a, b) => a.position.order - b.position.order)
    .map((widget, order) => ({ ...widget, position: { column, order } })));
}
export function newWidget(entry: GuildSpaceCatalogEntry): GuildSpaceWidget {
  const config: GuildSpaceWidgetConfig = entry.type === "image_text"
    ? { type: entry.type, title: null, text: null, image_hash: null } : { type: entry.type };
  return { id: `draft:${nextWidget++}`, type: entry.type, default_title: entry.name, locked: entry.locked,
    requires_hydration: false, position: { column: 0, order: 0 }, config };
}
export function seedWidgets(catalog: GuildSpaceCatalogEntry[]): GuildSpaceWidget[] {
  return [["leaderboard", "whiteboard"], ["popular_games"]].flatMap((types, column) => types.flatMap((type) => {
    const entry = catalog.find((item) => item.type === type);
    return entry ? [newWidget(entry)] : [];
  }).map((widget, order) => ({ ...widget, position: { column, order } })));
}
export function moveWidget(widgets: GuildSpaceWidget[], id: string, column: number, index: number): GuildSpaceWidget[] {
  const widget = widgets.find((item) => item.id === id);
  if (!widget) return widgets;
  const columns = [0, 1].map((col) => normalizeWidgets(widgets).filter((item) => item.position.column === col && item.id !== id));
  const target = column === 1 ? 1 : 0;
  columns[target].splice(Math.max(0, Math.min(index, columns[target].length)), 0, widget);
  return columns.flatMap((items, col) => items.map((item, order) => ({ ...item, position: { column: col, order } })));
}
export function availableCatalog(catalog: GuildSpaceCatalogEntry[], widgets: GuildSpaceWidget[]): GuildSpaceCatalogEntry[] {
  const counts = new Map<string, number>();
  for (const widget of widgets) counts.set(widget.type, (counts.get(widget.type) ?? 0) + 1);
  return catalog.filter((entry) => (counts.get(entry.type) ?? 0) < entry.max_instances);
}
export function serializeGuildSpace(space: GuildSpace) {
  const header: { custom_banner?: string | null } = {};
  if (space.header.custom_banner !== undefined) header.custom_banner = space.header.custom_banner;
  return { header, widgets: space.widgets.map(({ id, type, position, config }) => {
    const serialized = config.type === "image_text"
      ? { type: config.type, text: config.text, title: config.title, ...(config.image !== undefined ? { image: config.image } : {}) }
      : config;
    return { ...(id.startsWith("draft:") ? {} : { id }), type, position, config: serialized };
  }) };
}
export function hasDraftChanges(initial: GuildSpace, draft: GuildSpace): boolean {
  return !sameValue(initial, draft);
}
export function widgetVisible(widget: GuildSpaceWidget, manager: boolean, unlocked: ReadonlySet<string>, catalog: GuildSpaceCatalogEntry[]): boolean {
  const sku = catalog.find((entry) => entry.type === widget.type)?.powerup_sku_id;
  return manager || !widget.locked || (sku != null && unlocked.has(sku));
}
