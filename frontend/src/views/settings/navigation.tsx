import { createContext, useContext } from "react";
export interface SettingsNavigation { page: string; category: string | null; subpage: string | null; navigate(page: string, category?: string | null, subpage?: string | null): void; blocked?(): boolean; }
export const SettingsNavigationContext = createContext<SettingsNavigation>({ page: "account", category: null, subpage: null, navigate: () => { throw new Error("Settings navigation is not mounted"); } });
export const useSettingsNavigation = () => useContext(SettingsNavigationContext);
