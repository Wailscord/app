import { t } from "@/i18n";
import { ChevronSmallLeftIcon, ChevronSmallRightIcon } from "@/icons";

export function DiscoveryPages({ current, last, onChange }: { current: number; last: number; onChange: (page: number) => void }) {
  if (last < 2) return null;
  const start = Math.max(1, Math.min(current - 4, last - 8));
  const end = Math.min(start + 8, last);
  const pages = [];
  for (let page = start > 1 ? start + 2 : 1; page <= (end < last ? end - 2 : end); page++) pages.push(page);
  function number(page: number) {
    return <button key={page} className="discovery-page" aria-current={page === current ? "page" : undefined}
      aria-label={t("IGMs8S", { pageNumber: page })} onClick={page === current ? undefined : () => onChange(page)}>{page}</button>;
  }
  return <nav className="discovery-pages" aria-label={t("BUqwK8")}>
    <button disabled={current === 1} aria-label={t("vgfxaA")} onClick={() => onChange(current - 1)}>
      <ChevronSmallLeftIcon size="sm" /><span>{t("vgfxaA")}</span>
    </button>
    {start > 1 && <>{number(1)}<span aria-hidden>…</span></>}
    {pages.map(number)}
    {end < last && <span aria-hidden>…</span>}
    <button disabled={current >= last} aria-label={t("XiOHRX")} onClick={() => onChange(current + 1)}>
      <span>{t("XiOHRX")}</span><ChevronSmallRightIcon size="sm" />
    </button>
  </nav>;
}
