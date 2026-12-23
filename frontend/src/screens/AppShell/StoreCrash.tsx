import { Button, Heading } from "@/components/common";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { t } from "@/i18n";
import type { ReactNode } from "react";

export function StoreCrash({ children }: { children: ReactNode }) {
  return <ErrorBoundary fallback={<div className="crashScreen" role="alert">
    <Heading variant="heading-lg/semibold">{t("1PZdF7")}</Heading>
    <Button onClick={() => location.reload()}>{t("+hivLW")}</Button>
  </div>}>{children}</ErrorBoundary>;
}
