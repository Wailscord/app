import type { CSSProperties, ReactNode } from "react";
import { Button, Heading, Text, cx } from "@/components/common";
import { t } from "@/i18n";
import { ChevronSmallRightIcon } from "@/icons";

export function Placeholder({ className, style }: { className?: string; style?: CSSProperties }) {
  return <span className={cx("gameProfilePlaceholder", className)} style={style} aria-hidden />;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text tag="h2" variant="body-md/medium" color="text-subtle" className="gameProfileSectionTitle">{children}</Text>;
}

export function ProfileShelf({ title, onViewAll, children }: { title: string; onViewAll?: () => void; children: ReactNode }) {
  return <section className="gameProfileShelf">
    <header>
      <Heading variant="heading-lg/medium">{title}</Heading>
      {onViewAll && <Button variant="secondary" size="small" icon={ChevronSmallRightIcon} iconPosition="end" onClick={onViewAll}>{t("budhsM")}</Button>}
    </header>
    {children}
  </section>;
}

export function ProfileShelfSkeleton({ titleWidth, viewAll, count, item }: { titleWidth: number; viewAll?: boolean; count: number; item: ReactNode }) {
  return <section className="gameProfileShelf" aria-busy>
    <header>
      <Placeholder className="gameProfileShelfTitle" style={{ width: titleWidth }} />
      {viewAll && <Placeholder className="gameProfileShelfButton" />}
    </header>
    <div className="gameProfileShelfSkeletons" aria-hidden>
      {Array.from({ length: count }, (_, index) => <div key={index}>{item}</div>)}
    </div>
  </section>;
}
