import { useState, type KeyboardEvent } from "react";
import { Text, TextInput, cx } from "@/components/common";
import { t } from "@/i18n";
import { ChevronSmallLeftIcon, ChevronSmallRightIcon } from "@/icons";
import "./pageButtons.css";

interface Props {
  page: number;
  pages: number;
  jump: (page: number) => void;
  visible: number;
  compact?: boolean;
  className?: string;
}

function neighbours(page: number, pages: number, visible: number) {
  const before = Math.ceil(visible / 2), after = Math.floor(visible / 2);
  const [first, last] = page <= before ? [1, visible] : page > pages - after ? [pages - visible + 1, pages] : [page - before + 1, page + after];
  return [Math.max(first, 1), Math.min(last, pages)];
}

function Gap({ pages, jump }: Pick<Props, "pages" | "jump">) {
  const [value, setValue] = useState<string>();
  if (value === undefined) return <button type="button" className="pageButton pageGap wc-focus-ring" aria-label={t("CaOYqc")} onClick={() => setValue("")}>
    <Text tag="span" variant="heading-xs/semibold" aria-hidden>…</Text>
  </button>;
  const page = Number(value);
  return <div className="pageJump">
    <TextInput autoFocus inputMode="numeric" aria-label={t("CaOYqc")} value={value} onChange={(next) => { if (/^\d*$/.test(next)) setValue(next); }} onBlur={() => setValue(undefined)}
      onKeyUp={(event: KeyboardEvent) => {
        if (event.key !== "Enter" || page < 1 || page > pages) return;
        jump(page - 1);
        setValue(undefined);
      }} />
  </div>;
}

export function PageButtons({ page: index, pages, jump, visible, compact, className }: Props) {
  if (pages <= 1) return null;
  const page = index + 1;
  let [first, last] = neighbours(page, pages, visible);
  const gap = compact ? <Text className="pageGap" aria-hidden variant="heading-xs/semibold">…</Text> : <Gap pages={pages} jump={jump} />;
  const button = (target: number) => <button key={target} type="button" className={cx("pageButton pageRound wc-focus-ring", target === page && "pageActive")} aria-current={target === page ? "page" : undefined}
    aria-label={t("IGMs8S", { pageNumber: target })} onClick={target === page ? undefined : () => jump(target - 1)}><span>{target}</span></button>;
  const start = first > 1, end = last < pages;
  if (start) first += 2;
  if (end) last -= 2;
  return <div className={cx("pageControls", className)}><nav>
    <button type="button" rel="prev" className="pageButton pageEnd wc-focus-ring" disabled={page === 1} onClick={() => jump(index - 1)}>
      <ChevronSmallLeftIcon size="custom" width="1em" height="1em" aria-hidden /><span>{t("vgfxaA")}</span>
    </button>
    {start && <>{button(1)}{gap}</>}
    {Array.from({ length: last - first + 1 }, (_, offset) => button(first + offset))}
    {end && <>{gap}{!compact && button(pages)}</>}
    <button type="button" rel="next" className="pageButton pageEnd wc-focus-ring" disabled={page === pages} onClick={() => jump(index + 1)}>
      <span>{t("XiOHRX")}</span><ChevronSmallRightIcon size="custom" width="1em" height="1em" aria-hidden />
    </button>
  </nav></div>;
}
