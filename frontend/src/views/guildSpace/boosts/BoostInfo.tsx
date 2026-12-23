import { useState, type ReactNode } from "react";
import { Anchor, Heading, Text, cx } from "@/components/common";
import { BoostGemIcon, ChevronSmallDownIcon, HeartIcon, ShieldUserIcon } from "@/icons";
import { t, tx } from "@/i18n";
import type { MessageKey } from "@/i18n/keys";
import { assetURL } from "@/utils/cdn";
import "./manage.css";

export function BoostPerksList({ className }: { className?: string }) {
  const perks: [ReactNode, MessageKey][] = [
    [<BoostGemIcon aria-hidden />, "TZigSO"], [<img src={assetURL("185ece790f20d870.svg")} alt="" />, "hjQuV2"],
    [<ShieldUserIcon aria-hidden />, "2RUcaM"], [<HeartIcon aria-hidden />, "bJoZKV"],
  ];
  return <section className={cx("boostPerksList", className)}>
    <Heading variant="heading-xxl/semibold">{t("IzKs3o")}</Heading>
    <div>{perks.map(([icon, label]) => <div key={label}>{icon}<Text variant="body-md/medium" color="text-muted">{t(label)}</Text></div>)}</div>
  </section>;
}

const questions: [question: MessageKey, answer: MessageKey][] = [
  ["C4J8UB", "nhkk6k"], ["ai4ym2", "8zlqlD"], ["kMVGsC", "Vz/SCQ"], ["kYmXWF", "+OURPp"], ["LsX/vb", "3TeauK"],
  ["fRlnXU", "bTRacj"], ["8Mu5Q9", "2T5iPo"], ["6EN+TZ", "NZax1u"], ["f5B4EW", "Aje8Pb"],
];
export function BoostFAQ({ className }: { className?: string }) {
  const [open, setOpen] = useState<MessageKey>();
  return <section className={cx("boostFAQ", className)}>
    <Heading variant="heading-xxl/semibold">{t("HPJ6Nj")}</Heading>
    <ul>{questions.map(([question, answer]) => <li key={question} data-open={open === question}>
      <button type="button" aria-expanded={open === question} onClick={() => setOpen(open === question ? undefined : question)}>
        <span>{t(question)}</span><ChevronSmallDownIcon size="sm" color="var(--interactive-icon-default)" aria-hidden />
      </button>
      {open === question && <Text variant="body-sm/medium" color="text-muted">{tx(answer, { helpCenterUrl: "https://support.discord.com/hc/articles/360028038352",
        $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</Text>}
    </li>)}</ul>
  </section>;
}
