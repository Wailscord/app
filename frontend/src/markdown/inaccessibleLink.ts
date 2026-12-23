import { t } from "@/i18n";
import { openAlert } from "@/views/menus/alert";

export function openInaccessibleLink(kind: "user" | "channel") {
  openAlert({ title: t("r0DLNm"), body: t(kind === "user" ? "Fqqbhg" : "6Y0JlN") });
}
