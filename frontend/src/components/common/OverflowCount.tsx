import { t } from "@/i18n";

export function OverflowCount({ count }: { count: number }) {
  return <><span className="hiddenVisually">{t("RGr9tj", { count })}</span><span aria-hidden>{count > 99 ? ">99" : `+${count}`}</span></>;
}
