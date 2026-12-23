import { useState } from "react";
import { Text, Tooltip } from "@/components/common";
import { ChevronSmallLeftIcon, ChevronSmallRightIcon, WarningIcon } from "@/icons";
import { t } from "@/i18n";

export const PAGE_SIZE = 25;
const MAX_PAGES = 400;
const MAX_RESULTS = PAGE_SIZE * MAX_PAGES;

export function lastSearchPage(total: number) {
  return Math.max(0, Math.ceil(Math.min(MAX_RESULTS, total) / PAGE_SIZE) - 1);
}

function pageNumbers(page: number, last: number) {
  const start = Math.max(0, Math.min(page - 2, last - 4));
  const end = Math.min(last, start + 4);
  const pages: (number | "left" | "right")[] = [];
  if (start > 0) pages.push(0, "left");
  for (let n = start ? start + 2 : 0; n <= (end < last ? end - 2 : end); n++) pages.push(n);
  if (end < last) pages.push("right", last);
  return pages;
}

interface PageProps {
  page: number;
  total: number;
  busy: boolean;
  change: (page: number) => void;
}

function PageJump({ last, busy, change }: Pick<PageProps, "busy" | "change"> & { last: number }) {
  const [editing, setEditing] = useState(false);
  const label = t("CaOYqc");
  if (!editing) return <button type="button" className="searchPageGap" disabled={busy} aria-label={label} onClick={() => setEditing(true)}>…</button>;
  return <input autoFocus type="number" min={1} max={last + 1} required aria-label={label} onBlur={() => setEditing(false)}
    onKeyDown={(e) => {
      if (e.key === "Escape") setEditing(false);
      else if (e.key === "Enter") {
        if (e.currentTarget.validity.valid && !busy) {
          change(e.currentTarget.valueAsNumber - 1);
          setEditing(false);
        }
      } else return;
      e.stopPropagation();
      e.preventDefault();
    }} />;
}

export function PageLimitWarning({ page, total }: Pick<PageProps, "page" | "total">) {
  if (page !== MAX_PAGES - 1 || total <= MAX_RESULTS) return null;
  return <div className="searchPageWarning" role="status">
    <WarningIcon size="sm" /><Text variant="body-sm/medium">{t("E+2azY", { maxPages: MAX_PAGES })}</Text>
  </div>;
}

export function SearchPagination({ page, total, busy, change }: PageProps) {
  const last = lastSearchPage(total);
  if (!last) return null;
  return <footer className="searchPagination">
    <nav aria-label={t("BUqwK8")}>
      <button type="button" className="searchPageEnd" aria-label={t("vgfxaA")} disabled={busy || page === 0} onClick={() => change(page - 1)}>
        <ChevronSmallLeftIcon size="sm" /><span>{t("vgfxaA")}</span>
      </button>
      {pageNumbers(page, last).map((target) => {
        if (typeof target === "string") return <PageJump key={target} last={last} busy={busy} change={change} />;
        const button = <button key={target} type="button" disabled={busy} aria-current={target === page ? "page" : undefined}
          aria-label={t("IGMs8S", { pageNumber: target + 1 })} onClick={() => change(target)}>{target + 1}</button>;
        return target === MAX_PAGES - 1 && total > MAX_RESULTS
          ? <Tooltip key={target} text={t("E+2azY", { maxPages: MAX_PAGES })} labelChild={false}>{button}</Tooltip> : button;
      })}
      <button type="button" className="searchPageEnd" aria-label={t("XiOHRX")} disabled={busy || page === last} onClick={() => change(page + 1)}>
        <span>{t("XiOHRX")}</span><ChevronSmallRightIcon size="sm" />
      </button>
    </nav>
  </footer>;
}
