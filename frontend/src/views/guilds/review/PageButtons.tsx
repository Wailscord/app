import { t } from "@/i18n";
import { ChevronSmallLeftIcon, ChevronSmallRightIcon } from "@/icons";
import "./memberDirectory.css";

interface Props {
  page: number;
  pages: number;
  jump: (page: number) => void;
  visible: number;
}

export function PageButtons({ page, pages, jump, visible }: Props) {
  if (pages <= 1) return null;
  const first = Math.max(0, Math.min(page - Math.floor(visible / 2), pages - visible));
  return <nav aria-label={t("BUqwK8")}>
    <button type="button" aria-label={t("vgfxaA")} disabled={!page} onClick={() => jump(page - 1)}><ChevronSmallLeftIcon size="sm" /></button>
    {Array.from({ length: Math.min(visible, pages) }, (_, n) => first + n).map((i) =>
      <button key={i} type="button" aria-current={page === i ? "page" : undefined} aria-label={t("IGMs8S", { pageNumber: i + 1 })}
        onClick={() => jump(i)}>{i + 1}</button>)}
    <button type="button" aria-label={t("XiOHRX")} disabled={page + 1 >= pages} onClick={() => jump(page + 1)}><ChevronSmallRightIcon size="sm" /></button>
  </nav>;
}
