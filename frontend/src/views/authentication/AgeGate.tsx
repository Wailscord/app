import { useEffect, useState } from "react";
import { Anchor, Button } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { t, tx, type TagHandler } from "@/i18n";
import { proxied } from "@/platform/native";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import { openModal } from "@/views/menus/shared";
import { BirthdayModal } from "./BirthdayModal";
import { ageDialogCopy, spacesGated, useSpaceGatePolicy, type AgeGateSource } from "./spaceGate";

const graphic = "https://cdn.discordapp.com/assets/content/9d1441338ce9090a7c1e9fab8fe34e58daa2ab7df4ac84fa280c308869d8f27b.svg";
const helpURL = "https://support.discord.com/hc/articles/360040724612";
const link: TagHandler = (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor>;

export function AgeGateModal({ source, onClose, onDismiss = onClose }: { source: AgeGateSource; onClose: () => void; onDismiss?: () => void }) {
  const policy = useSpaceGatePolicy();
  const [verifying, setVerifying] = useState(false);
  const copy = ageDialogCopy(policy, source);
  const allowed = policy.nsfwAllowed === true && !spacesGated(policy);
  useEffect(() => { if (allowed) onClose(); }, [allowed, onClose]);
  if (allowed) return null;
  if (!copy) return <BirthdayModal title={t(source === "server" ? "vAymlG" : "F8otRo")} subtitle={tx("n3QjDE", { helpURL, $link: link })}
    graphic={proxied(graphic)} onClose={onDismiss} onSubmitted={onClose} />;
  if (verifying) return <AgeVerification onClose={() => setVerifying(false)} />;
  const back = <Button key="back" variant={copy.emphasizeBack ? "brand" : "secondary"} onClick={onDismiss}>{t(copy.disagreement)}</Button>;
  const confirm = copy.agreement && <Button key="confirm" variant={copy.emphasizeBack ? "secondary" : "brand"} onClick={() => setVerifying(true)}>{t(copy.agreement)}</Button>;
  return <IllustratedModal title={t(copy.title)} subtitle={tx(copy.description, { helpURL, $link: link })} graphic={proxied(graphic)} onClose={onDismiss}
    footer={copy.emphasizeBack ? <>{confirm}{back}</> : <>{back}{confirm}</>} />;
}

export function openAgeGate(source: AgeGateSource) {
  openModal((close) => <AgeGateModal source={source} onClose={close} />);
}
