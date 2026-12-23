import { t } from "@/i18n";
import type { ClientTheme } from "@/utils/clientTheme";
import { ShareCard } from "@/views/chat/message/ShareCard";
import { planThemeShare } from "./themeShare";

export function ShareTheme({ theme, close }: { theme: ClientTheme; close(): void }) {
  return <ShareCard title={t("zgFs8C")} close={close} plan={(rows, comment, cancelled) => planThemeShare(theme, rows, comment, cancelled)} />;
}
