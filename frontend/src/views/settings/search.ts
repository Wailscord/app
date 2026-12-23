import { createContext, useContext, type ReactNode } from "react";
import { t } from "@/i18n";
import { fuzzy } from "@/utils/fuzzy";
import type { SettingsCategory, SettingsGroup, SettingsPage } from "./pages";

export const VisibleCategories = createContext<readonly SettingsCategory[] | undefined>(undefined);
export const RowQuery = createContext("");

export function useSettingVisible(title: ReactNode) {
  const query = useContext(RowQuery);
  return !query || typeof title !== "string" || fuzzy(query, title.toLowerCase());
}

export function searchSettings(groups: SettingsGroup[], text: string) {
  const query = text.trim().toLowerCase();
  if (!query) return { groups, logout: true };
  const matches = (label: string) => fuzzy(query, label.toLowerCase());
  const other = matches(t("2kOEFe"));
  const results: SettingsGroup[] = [];
  for (const group of groups) {
    if (group.label ? matches(group.label) : other) {
      results.push(group);
      continue;
    }
    const pages: SettingsPage[] = [];
    for (const page of group.pages) {
      if (matches(page.label) || page.terms?.some(matches)) {
        pages.push(page);
        continue;
      }
      if (!page.categories) continue;
      const categories: SettingsCategory[] = [];
      for (const category of page.categories) {
        if (matches(category.label) || category.terms?.some(matches)) categories.push(category);
        else if (category.controls?.some(matches)) categories.push({ ...category, rowQuery: query });
      }
      if (categories.length) pages.push({ ...page, categories });
    }
    if (pages.length) results.push({ ...group, pages });
  }
  return { groups: results, logout: other || matches(t("2jxGer")) };
}
