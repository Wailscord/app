import { TabBar } from "@/components/common";
import { t } from "@/i18n";
import type { ChatSidePanel } from "@/views/uiState";

export type SearchPanel = Extract<ChatSidePanel, { kind: "search" }>;
export type DMScope = Exclude<SearchPanel["scope"], "guild">;

export function DMSearchScope({ scope, onChange }: { scope: DMScope; onChange: (scope: DMScope) => void }) {
  return <TabBar className="dmSearchScope" type="top-pill" aria-label={t("m7OrlR")} selected={scope}
    items={[{ id: "dm", label: t("jRkYAh") }, { id: "allDMs", label: t("lWpJ/t") }]}
    onSelect={(id) => onChange(id === "allDMs" ? "allDMs" : "dm")} />;
}
