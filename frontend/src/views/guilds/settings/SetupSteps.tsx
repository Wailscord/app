import type { ReactNode } from "react";
import { Heading, Text } from "@/components/common";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, CircleCheckIcon } from "@/icons";
import "./setupSteps.css";

export function SetupStep({ done, children }: { done: boolean; children: ReactNode }) {
  return <li data-completed={done}><Text tag="span" variant="body-md/normal" color="interactive-text-active">{children}</Text>
    {done ? <CircleCheckIcon size="md" color="var(--brand-500)" secondaryColor="white" /> : <span className="setupStepOpen" />}</li>;
}

export function SetupProgress({ label, value, max, color }: { label: string; value: number; max: number; color?: string }) {
  return <div className="setupProgress" role="progressbar" aria-label={label} aria-valuemax={max} aria-valuenow={value}>
    <div style={{ width: `${value / max * 100}%`, background: color }} /></div>;
}

export function SetupToggle({ title, collapsed, onToggle }: { title: string; collapsed: boolean; onToggle(): void }) {
  const Arrow = collapsed ? ChevronSmallDownIcon : ChevronSmallUpIcon;
  return <button type="button" className="setupToggle wc-focus-ring" aria-expanded={!collapsed} onClick={onToggle}>
    <Heading variant="heading-sm/semibold">{title}</Heading><Arrow size="md" /></button>;
}

export function StepIndicator({ number, total }: { number: number; total: number }) {
  const label = t("fHz6eR", { number, total });
  return <span className="setupIndicator" role="progressbar" aria-label={label} aria-valuetext={label} aria-valuemin={0} aria-valuemax={total + 1} aria-valuenow={number}>
    <span style={{ transform: `translate3d(${number / (total + 1) * 100 - 100}%, 0, 0)` }} /></span>;
}
