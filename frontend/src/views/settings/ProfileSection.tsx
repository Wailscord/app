import type { ReactNode, Ref } from "react";
import { FormTitle, Text, cx } from "@/components/common";
import { NitroWheelIcon } from "@/icons";
import { t } from "@/i18n";
import "./account.css";

export interface ProfileSectionProps {
  title: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  nitro?: boolean;
  divided?: boolean;
  disabled?: boolean;
  ref?: Ref<HTMLDivElement>;
  children: ReactNode;
}

export function ProfileSection({ title, description, badge, nitro, divided, disabled, ref, children }: ProfileSectionProps) {
  return <div ref={ref} className={cx("profileSection", divided && "divided")} data-disabled={disabled || undefined}>
    <FormTitle className="profileSectionTitle">{title}{nitro && <NitroWheelIcon size="xs" aria-label={t("ZCsqqJ")} />}{badge}</FormTitle>
    {description != null && <Text variant="body-sm/normal" className="profileSectionDescription">{description}</Text>}
    {children}
  </div>;
}
