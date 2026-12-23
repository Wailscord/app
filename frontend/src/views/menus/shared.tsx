import type { ReactNode } from "react";
import type { MenuEntry } from "@/components/common";
import { showToast, useContributions } from "@/extensions/registry";
import { t } from "@/i18n";
import { MUTE_DURATIONS } from "@/stores/actions/channels";
import { formatDate } from "@/utils/dates";

let modalSeq = 0;

export function openModal(render: (close: () => void) => ReactNode): () => void {
  const key = `views-${++modalSeq}`;
  const close = () => useContributions.setState((s) => ({ modals: s.modals.filter((m) => m.key !== key) }));
  useContributions.setState((s) => ({ modals: [...s.modals, { key, ext: "core", render, close }] }));
  return close;
}

export function copyText(text: string, confirmation?: string | (() => void), failure?: string): void {
  navigator.clipboard.writeText(text).then(() => {
    if (typeof confirmation === "function") confirmation();
    else if (confirmation) showToast(confirmation, { kind: "success" });
  }).catch((error: unknown) => {
    console.error("[menus] clipboard write failed", error);
    showToast(failure ?? String(error), { kind: "error" });
  });
}

export function muteDurationEntries(onSelect: (seconds: number) => void): MenuEntry[] {
  return MUTE_DURATIONS.map((d) => ({ type: "item", id: String(d.value), label: t(d.key), action: () => onSelect(d.value) }));
}

export function muteEndText(config: { end_time: string | null } | null | undefined): string | undefined {
  if (config?.end_time == null) return undefined;
  return t("j7h4AJ", { endTime: formatDate(config.end_time, "L LT") });
}
