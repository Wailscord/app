import { useState, type ReactNode, type MouseEvent } from "react";
import { Anchor, Avatar, Heading, Modal, Text } from "@/components/common";
import type { AccountStanding, EvidenceAttachment, FlaggedMessage, Violation } from "@/discord/accountStanding";
import { getLocale, t, tx, type TagHandler } from "@/i18n";
import { ChevronSmallRightIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useCurrentUser } from "@/stores";
import { appealRoute, isSuspendedStanding } from "@/stores/actions/accountStanding";
import { userAvatarURL } from "@/utils/cdn";
import { messageTimestamp } from "@/utils/dates";
import { timestampFromId } from "@/utils/snowflake";
import { fitSize, VIDEO_EXT } from "@/views/chat/accessories/mosaic";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import { SuspendedAgeVerification } from "@/views/familyCenter/SuspendedAgeVerification";
import { appealsLink, StandingAppeal } from "./StandingAppeal";

const terms = "https://discord.com/terms";
const guidelines = "https://discord.com/guidelines";
const stop = (event: MouseEvent) => event.stopPropagation();
const legalLink: TagHandler = (children, key, href) => <Anchor key={key} href={href} onClick={stop} onKeyDown={(e) => e.stopPropagation()}>{children}</Anchor>;
export const policyLinks = { termsOfService: terms, communityGuidelines: guidelines, tosLink: terms, communityGuidelinesLink: guidelines, $link: legalLink };

const emphasize: TagHandler = (children, key) => <strong key={key}>{children}</strong>;
export function violationTitle({ description, guild_metadata: guild }: Violation, detail = false) {
  const key = !guild ? (detail ? "HpvELh" : "QY4g5t") : guild.member_type === 1 ? (detail ? "X1ngSd" : "Lb0HVv") : "rmpEPD";
  return tx(key, { description, descriptionHook: emphasize, classification_type: description, classificationHook: emphasize, guildName: guild?.name });
}

function EvidenceMedia({ file }: { file: EvidenceAttachment }) {
  const [revealed, setRevealed] = useState(false);
  const [failed, setFailed] = useState(false);
  const { width, height } = fitSize({ width: file.width ?? 372, height: file.height ?? 279, maxWidth: 372, maxHeight: 279 });
  if (!revealed) return <button type="button" className="standingSpoiler" style={{ width, aspectRatio: `${width} / ${height}` }} onClick={() => setRevealed(true)}>
    <span>{t("F+x38C")}</span>
  </button>;
  const video = VIDEO_EXT.test(file.filename);
  const src = proxied(file.url);
  if (failed || !src) return <Text color="text-muted" role="status">{t(video ? "TDRvqs" : "sAfT1K")}</Text>;
  return video ? <video width={width} controls playsInline muted preload="metadata" src={src} onError={() => setFailed(true)} />
    : <img width={width} alt={file.filename} src={src} onError={() => setFailed(true)} />;
}

function Evidence({ message }: { message: FlaggedMessage }) {
  const user = useCurrentUser();
  const [revealText, setRevealText] = useState(false);
  return <section className="standingSection">
    <SectionTitle>{t("s64CMg")}</SectionTitle>
    <div className="standingEvidence">
      {user && <Avatar size={40} aria-hidden src={userAvatarURL(user, false, 40)} />}
      <div className="standingMessage">
        <div><Text tag="span" variant="body-md/medium" color="text-strong">{user?.global_name || user?.username}</Text>{" "}
          <Text tag="span" variant="body-xs/normal" color="text-muted">{messageTimestamp(timestampFromId(message.id))}</Text>
        </div>
        {message.content && (!revealText && message.content.includes("||")
          ? <button type="button" className="standingSpoiler" onClick={() => setRevealText(true)}><span>{t("F+x38C")}</span></button>
          : <Text selectable className="standingEvidenceText" dir="auto">{message.content}</Text>)}
        {message.attachments.map((file) => <EvidenceMedia key={file.id} file={file} />)}
      </div>
    </div>
  </section>;
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <Heading level={3} color="text-muted" variant="heading-sm/medium">{children}</Heading>;
}

function Consequences({ violation, underage }: { violation: Violation; underage: boolean }) {
  const { actions, max_expiration_time: expiry, has_indefinite_suspension: indefinite } = violation;
  const showEnd = expiry && !indefinite && !actions.some((action) => action.action_type === 0);
  return <section className="standingSection">
    <SectionTitle>{t("O2nYk+")}</SectionTitle>
    <ul>{underage ? <li>{t("rn3Gto")}</li> : <>
      {actions.flatMap((action) => action.descriptions).map((text, i) => <li key={i}>{text}</li>)}
      {showEnd && <li>{t("TByIjT", { expirationDate: new Date(expiry).toLocaleDateString(getLocale(), { dateStyle: "medium" }) })}</li>}
    </>}</ul>
  </section>;
}

function ReviewEntry({ route, onReview }: { route: ReturnType<typeof appealRoute>; onReview(): void }) {
  if (route === "appealed") return <Text color="text-muted" role="status">{t("I2H0/E")}</Text>;
  if (route === "expired") return <div className="standingWindow">
    <Text variant="body-sm/medium">{t("PHriyz")}</Text>
    <Text variant="body-sm/normal" color="text-muted">{t("YsxY1D")}</Text>
  </div>;
  return <Text color="text-muted">{tx("IFxUaT", { letUsKnowHook: (children, key) => route === "appeal"
    ? <button type="button" className="standingLetUsKnow" key={key} onClick={onReview}>{children}</button>
    : <Anchor key={key} href={appealsLink}>{children}</Anchor> })}</Text>;
}

interface StandingViolationProps {
  standing: AccountStanding;
  violation: Violation;
  submitted: boolean;
  onSubmitted(): void;
  refresh(): void;
  onClose(): void;
}

export function StandingViolation({ standing, violation, submitted, onSubmitted, refresh, onClose }: StandingViolationProps) {
  const [dialog, setDialog] = useState<"appeal" | "age">();
  const message = violation.flagged_content?.[0];
  const evidence = message && <Evidence message={message} />;
  if (dialog === "appeal") return <StandingAppeal standing={standing} violation={violation} evidence={evidence} onSubmitted={onSubmitted} onClose={() => setDialog(undefined)} />;
  if (dialog === "age" && isSuspendedStanding(standing)) return <SuspendedAgeVerification onClose={() => setDialog(undefined)} onChange={refresh} />;
  if (dialog === "age") return <AgeVerification onClose={() => setDialog(undefined)} onComplete={refresh} />;
  const route = submitted ? "appealed" : appealRoute(standing, violation);
  return <Modal title={violationTitle(violation, true)} onClose={onClose} className="standingDetail" size="medium">
    {evidence}
    <Consequences violation={violation} underage={route === "underage"} />
    <section className="standingSection">
      <SectionTitle>{t(route === "age" ? "RVEiD0" : "977iei")}</SectionTitle>
      {route === "underage" && <ul><li>{t("yV/t/V")}</li></ul>}
      {route === "age" && <button type="button" className="standingPolicy" onClick={() => setDialog("age")}>{t("YQPbuc")}<ChevronSmallRightIcon size="md" /></button>}
      <Text variant="body-sm/normal">{tx(route === "underage" ? "vPOpia" : "1Z/+aA", policyLinks)}</Text>
      {route !== "underage" && route !== "age" && <>
        {violation.explainer_link && <Anchor className="standingPolicy" href={violation.explainer_link}>
          {t("zxUdpj", { classificationDescription: violation.description })}<ChevronSmallRightIcon size="md" />
        </Anchor>}
        <ReviewEntry route={route} onReview={() => setDialog("appeal")} />
      </>}
    </section>
  </Modal>;
}
