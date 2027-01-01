import { useState, type ReactNode } from "react";
import { Avatar, Button, Clickable, Heading, Modal, Text, TextButton } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import type { User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx, useLocale, type MessageKey } from "@/i18n";
import { ChatIcon, ChevronSmallRightIcon, CircleCheckIcon, CircleInformationIcon, CircleXIcon, DenyIcon, EyeSlashIcon, FlagIcon, ThumbsDownIcon, ThumbsUpIcon, WarningIcon } from "@/icons";
import { openContentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import type { Warning } from "@/stores/actions/directSafety";
import { useFamilyCenter } from "@/stores/familyCenter";
import { useUserStore } from "@/stores/user";
import { userAvatarURL } from "@/utils";
import { openSettings } from "@/views/settings/store";
import { BreathingBreak } from "./BreathingBreak";

const intro = "https://cdn.discordapp.com/assets/content/971d3a140aa11a3830346a83266ea28b2f4e586e9b4f02eed4315538f6a9ebbe.svg";
const book = "https://cdn.discordapp.com/assets/content/c92ddc6e60cbb4934debf8ee99ddd9be4bab2f0f3f66bccd2d672c128e3561b9.svg";
const alertsArticle = "https://support.discord.com/hc/articles/18210977897239";
const guide = "https://support.discord.com/hc/articles/28084948873623";

export type SafetyPage = "intro" | "intro-tips" | "action" | "tools" | "about" | "tips" | "break" | "more" |
  "confirm-block" | "more-block" | "confirm-ignore" | "tool-block" | "banner-block";
interface Props {
  page: SafetyPage;
  sender: User;
  name: string;
  alert: Warning;
  busy: boolean;
  blocked: boolean;
  ignored: boolean;
  reported: boolean;
  canReport: boolean;
  open(page: SafetyPage): void;
  close(): void;
  block(andReport?: boolean): void;
  ignore(): void;
  mute(): void;
  report(): void;
  vote(value: 0 | 1): void;
  falsePositive(): void;
}

function useHelpline(): { url: string; label: MessageKey; description: MessageKey } {
  const adult = useFamilyCenter(s => s.ageGroup === "adult");
  const country = useUserStore(s => s.countryCode);
  const locale = useLocale();
  if (adult) return { url: "https://nofiltr.org/resources-hub/", label: "65XQar", description: "g5uwC5" };
  if (country === "US" && (locale === "en-US" || locale === "es-ES")) {
    return { url: "https://www.crisistextline.org/", label: "sZf6cz", description: "iNcsrW" };
  }
  return { url: "https://discord.findahelpline.com/", label: "HQ2nKl", description: "S9O1ZZ" };
}

function Row({ title, description, children, onClick }: { title: MessageKey; description?: MessageKey; children?: ReactNode; onClick?: () => void }) {
  const labels = <div className="dmSafetyDetails">
    <Text variant="body-md/semibold" color="text-strong">{t(title)}</Text>
    {description && <Text variant="body-xs/medium">{t(description)}</Text>}
  </div>;
  return onClick ? <Clickable className="dmSafetyRow" onClick={onClick}>{labels}<ChevronSmallRightIcon size="md" /></Clickable>
    : <div className="dmSafetyRow">{labels}{children}</div>;
}

function Tips() {
  return <section className="dmSafetyTips">
    <Heading variant="heading-lg/semibold">{t("0QSL1C")}</Heading>
    <ol>{(["bCWw8l", "mzSucz", "ZkmC7s"] as const).map((key, index) => <li key={key}>
      <span className="dmSafetyNumber">{index + 1}</span><Text variant="body-sm/medium">{t(key)}</Text>
    </li>)}</ol>
  </section>;
}

function Footer({ busy, close, back }: { busy: boolean; close(): void; back?: () => void }) {
  return <><TextButton variant="secondary" textVariant="body-sm/normal" disabled={busy} onClick={close}>{t("cpT0Cq")}</TextButton>
    {back && <TextButton variant="secondary" textVariant="body-sm/normal" disabled={busy} onClick={back}>{t("13/7kX")}</TextButton>}</>;
}

function Takeover({ page, name, open, close, busy, blocked, block, report, reported, canReport }: Props) {
  const help = useHelpline();
  const title = t(page === "action" ? "mWO+ys" : page === "intro" ? "sSMgC6" : "eAbVfS");
  return <Modal aria-label={title} className="dmSafetyModal dmSafetyTakeover" onClose={close} dismissable={!busy}
    footer={<Footer busy={busy} close={close} back={page === "intro" ? undefined : () => open("intro")} />}>
    {page !== "action" && <img className="dmSafetyArt" src={proxied(page === "intro" ? intro : book)} alt={t(page === "intro" ? "3QhxXJ" : "2mJo21")} />}
    <Heading variant="heading-xl/semibold">{title}</Heading>
    {page === "intro-tips" ? <Tips /> : <>
      <Text variant="body-md/medium" className="dmSafetyDescription">{page === "intro" ? t("q2QrTY", { username: name }) : t("S0XtKF")}</Text>
      <div className="dmSafetyChoices">
        {page === "intro" ? <>
          <Button fullWidth onClick={() => open("action")}>{t("+o4Q7e")}</Button>
          <Button fullWidth variant="secondary" onClick={() => open("intro-tips")}>{t("xLkGzP")}</Button>
        </> : <>
          <Button fullWidth icon={CircleXIcon} submitting={busy} onClick={() => block()}>{t(blocked ? "XyHpKH" : "l4Emac")}</Button>
          <Button fullWidth variant="secondary" icon={FlagIcon} disabled={busy || reported || !canReport} onClick={report}>{t(reported ? "QvwOJ6" : "7fHyE6")}</Button>
          <Button fullWidth variant="secondary" icon={ChatIcon} disabled={busy} onClick={() => openContentLink(help.url)}>{t(help.label)}</Button>
        </>}
      </div>
    </>}
  </Modal>;
}

function Tools({ page, open, close, busy, ignored, blocked, canReport, block, ignore, report, falsePositive }: Props) {
  const help = useHelpline();
  const title = t(page === "tips" ? "EtNxi6" : page === "about" ? "qI14KM" : "MAhAp6");
  return <Modal title={title} aria-label={t("eXlt01")} className="dmSafetyModal dmSafetyTools" onClose={close} dismissable={!busy}
    footer={<Footer busy={busy} close={close} back={page === "tools" ? undefined : () => open("tools")} />}>
    {page === "tips" ? <Tips /> : page === "about" ? <div className="dmSafetyAbout">
      <Text variant="body-md/normal">{tx("njJ/Cg", { learnMoreLink: alertsArticle })}</Text>
      <Button fullWidth disabled={busy} onClick={() => { close(); openSettings("content-and-social"); }}>{t("qpWnyC")}</Button>
      <Text variant="body-sm/normal" color="text-muted">{tx("2uYViD", { reportFalsePositiveHook: (label, key) =>
        <button type="button" className="wc-focus-ring" key={key} onClick={falsePositive} disabled={busy}>{label}</button> })}</Text>
    </div> : <>
      <div className="dmSafetyGroup">
        <Row title="B7ZT06" description="fCfp49"><Button variant="secondary" size="small" onClick={ignore} disabled={blocked || busy}>{t(ignored ? "9e0wLn" : "B7ZT06")}</Button></Row>
        <Row title="oDxaKy" description="Lj37az"><Button size="small" onClick={() => blocked ? block() : open("tool-block")} disabled={busy}>{t(blocked ? "Hro40y" : "oDxaKy")}</Button></Row>
        <Row title="X27yhD" description="0tydOa"><Button variant="secondary" size="small" onClick={report} disabled={!canReport || busy}>{t("X27yhD")}</Button></Row>
      </div>
      <div className="dmSafetyGroup">
        <Row title="syuaPI" description="LLBnNk"><Button variant="secondary" size="small" onClick={() => open("break")} disabled={busy}>{t("rzvzyZ")}</Button></Row>
        <Row title="7LgVmt" description="pwoRjc" onClick={() => open("tips")} />
        <Row title="ZSbbMJ" description={help.description}><Button variant="secondary" size="small" onClick={() => openContentLink(help.url)}>{t("rK4Gqv")}</Button></Row>
      </div>
      <div className="dmSafetyGroup"><Row title="otdt24" onClick={() => open("about")} /></div>
    </>}
  </Modal>;
}

const scamTips = [["wSZfJR", "CRwzW5"], ["cmMUaB", "n6G1ue"], ["5SPKSy", "eyjeJQ"]] as const;
const strangerTips = [["26fDv4"], ["togDfk"], ["O4Ljca"]] as const;

function MoreTips({ alert, busy, close, open, ignored, blocked, mute, ignore, vote }: Props) {
  const stolen = alert.type === 4;
  function feedback(value: 0 | 1) {
    if (value === alert.feedback_type || busy) return;
    vote(value);
    showToast(t("gd/Yqs"));
  }
  return <IllustratedModal className="dmMoreTips" title={t("lyt43P")} subtitle={t(stolen ? "/uid3p" : "DJMZX6")} graphic={proxied(book)} onClose={close} dismissable={!busy}>
    <div>{(stolen ? scamTips : strangerTips).map(([title, detail], i) => <div key={title} className="dmSafetyRow">
      <span className="dmSafetyNumber">{i + 1}</span>
      <div className="dmSafetyDetails"><Text variant="body-md/semibold" color="text-strong">{t(title)}</Text>
        {detail && <Text variant="body-xs/medium" color="text-subtle">{t(detail)}</Text>}</div>
    </div>)}
      {stolen && <Text variant="body-sm/medium">{tx("UkH122", { learnMoreLink: "https://discord.com/safety/understanding-and-avoiding-common-scams" })}</Text>}
    </div>
    <Text variant="body-sm/medium">{t("K5FKtc")}</Text>
    <div className="dmSafetyGroup">
      {stolen ? <Row title="ftIK2A" description="w2ve0t"><Button variant="secondary" size="small" onClick={mute} disabled={busy}>{t("ftIK2A")}</Button></Row> : <>
        <Row title="avyV7P" description="naWE6W"><Button variant="secondary" size="small" onClick={ignore} disabled={blocked || busy}>{t(ignored ? "3SrzRT" : "avyV7P")}</Button></Row>
        <Row title="5QYPO2" description="G08MKu"><Button variant="danger" size="small" onClick={() => open("more-block")} disabled={blocked || busy}>{t("5QYPO2")}</Button></Row>
      </>}
    </div>
    <div className="dmSafetyFeedback">
      <Text variant="body-sm/medium">{t("L84yVm")}</Text>
      <div>{([ThumbsUpIcon, ThumbsDownIcon] as const).map((Icon, index) => <button key={index} aria-label={t(index ? "COp9BO" : "2GrOCN")} type="button"
        className="wc-focus-ring" aria-pressed={alert.feedback_type === index} disabled={busy || alert.feedback_type === index} onClick={() => feedback(index ? 1 : 0)}><Icon size="xs" /></button>)}</div>
    </div>
  </IllustratedModal>;
}

const blockEffects = [["fjFJFV", "8SIMPz"], ["QCrmqS", "TKDMoN"], ["lkm/a8", "8j3qaC"]] as const;
const ignoreEffects = [["ruhGkg", "/FWKKC"], ["N9v3eq", "ddpuJg"], ["4ycGE0", "5yfN+o"]] as const;

function ContactDecision({ sender, name, page, close, open, busy, blocked, ignored, block, ignore }: Props) {
  const ignoring = page === "confirm-ignore";
  const [fromMore] = useState(page === "more-block");
  const cancel = fromMore ? () => open("more") : close;
  const title = t(ignoring ? "WrQD/Y" : "CIbzHR", { username: name });
  return <Modal className="dmContactDecision" aria-label={title} dismissable={!busy} onClose={cancel} footer={<>
    <Button variant="secondary" onClick={cancel} disabled={busy}>{t("ETE/oC")}</Button>
    <Button variant={ignoring ? "brand" : "danger"} submitting={busy} disabled={blocked || ignoring && ignored} onClick={ignoring ? ignore : () => block()}>{t(ignoring ? "ytCpKs" : "l4Emac")}</Button>
  </>}>
    <div className="dmContactHeader"><div className="dmContactAvatar"><Avatar size={56} src={userAvatarURL(sender, false, 64)} aria-hidden />
      {ignoring ? <EyeSlashIcon /> : <DenyIcon />}</div>
      <div><Heading variant="heading-xl/semibold" color="text-strong">{title}</Heading>
        <Text variant="body-md/medium">{t(ignoring ? "JKL1u1" : "S70jou")}</Text></div>
    </div>
    {(ignoring ? ignoreEffects : blockEffects).map(([title, detail], i) => <div key={title} className="dmSafetyRow">
      {i < 2 ? <CircleCheckIcon /> : ignoring ? <CircleInformationIcon /> : <WarningIcon />}
      <div className="dmSafetyDetails"><Text variant="body-md/semibold" color="text-strong">{t(title)}</Text><Text variant="body-xs/medium" color="text-subtle">{t(detail)}</Text></div>
    </div>)}
    {!ignored && <><Text variant="body-sm/semibold" color="text-default" className="dmContactOther">{t(ignoring ? "1v01gh" : "+BJTcB")}</Text><div className="dmSafetyGroup">
      <Row title={ignoring ? "bwxY30" : "hC8tcc"} description={ignoring ? "NTnf1T" : "If89rE"}>
        <Button size="small" variant="secondary" disabled={busy} onClick={() => open(ignoring ? fromMore ? "more-block" : "confirm-block" : "confirm-ignore")}>{t(ignoring ? "QdfUHE" : "mxJOd9")}</Button>
      </Row></div><Text variant="body-sm/medium" className="dmContactGuide">{tx(ignoring ? "Hjvqr6" : "DJN6eZ", { articleLink: guide })}</Text></>}
  </Modal>;
}

export function SafetyDialogs(props: Props) {
  const { page, name, close, open, busy, blocked, canReport, block } = props;
  switch (page) {
    case "intro": case "intro-tips": case "action": return <Takeover {...props} />;
    case "tools": case "tips": case "about": return <Tools {...props} />;
    case "break": return <BreathingBreak onClose={close} />;
    case "more": return <MoreTips {...props} />;
    case "banner-block": case "tool-block": return <Modal title={t("x5pOn9", { name })} subtitle={t("aedkso")} size="small" className="dmSafetyBlock"
      onClose={page === "tool-block" ? () => open("tools") : close} dismissable={!busy} footer={<>
        <Button variant="secondary" disabled={busy || blocked || !canReport} onClick={() => block(true)}>{t("3pzujz")}</Button>
        <Button disabled={busy || blocked} onClick={() => block()}>{t("MzsUsp")}</Button>
      </>} />;
    default: return <ContactDecision {...props} />;
  }
}
