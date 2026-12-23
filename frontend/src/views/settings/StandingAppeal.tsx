import { useRef, useState, type ReactNode } from "react";
import { Anchor, Button, Heading, Modal, RadioGroup, Text, TextArea } from "@/components/common";
import type { AccountStanding, AppealSignal, Violation } from "@/discord/accountStanding";
import { ChevronSmallRightIcon } from "@/icons";
import { t, tx, type TagHandler } from "@/i18n";
import { appealRoute, requestReview, supportsInAppReview } from "@/stores/actions/accountStanding";
import { DiscordAPIError } from "@/stores/actions/messages";
import { assetURL } from "@/utils";
import "./standingAppeal.css";

export const appealsLink = "https://support.discord.com/hc/requests/new?ticket_form_id=360000029731";
const signals: AppealSignal[] = [0, 1, 2, 3];

function reason(signal: AppealSignal) {
  switch (signal) {
    case 0: return t("mZffAi");
    case 1: return t("wgZVAn");
    case 2: return t("eu8G4k");
    case 3: return t("XU3s6r");
  }
}

const inlineLink: TagHandler = (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor>;

function AppealLink({ href, children }: { href: string; children: string }) {
  return (
    <Anchor className="standingAppealLink" href={href}>
      <Text variant="body-md/semibold" color="text-strong">{children}</Text>
      <ChevronSmallRightIcon aria-hidden />
    </Anchor>
  );
}

function Policy({ description }: { description: string }) {
  return <Text className="standingAppealPolicy" variant="body-md/semibold">{description.charAt(0).toUpperCase()}{description.slice(1)}</Text>;
}

function PolicyOverview({ violation, evidence, showDSA }: { violation: Violation; evidence: ReactNode; showDSA: boolean }) {
  const { is_coppa, is_developer_classification, explainer_link } = violation;
  return (
    <div className="standingAppealOverview">
      {evidence}
      <Text className="standingAppealLabel" variant="body-xs/semibold">{t("xsdcxh")}</Text>
      <Policy description={violation.description} />
      <div className="standingAppealLinks">
        {is_coppa && <AppealLink href={appealsLink}>{t("gJs+kf")}</AppealLink>}
        {is_developer_classification && <AppealLink href="https://dis.gd/app-appeal">{t("n9cZTH")}</AppealLink>}
        {!is_coppa && explainer_link && <AppealLink href={explainer_link}>{t("Vtyn/7")}</AppealLink>}
        {!is_coppa && !is_developer_classification && !explainer_link && violation.appeal_ingestion_type === 0 && (
          <AppealLink href={appealsLink}>{t("C5q+pW")}</AppealLink>
        )}
      </div>
      {showDSA && <Text variant="body-xs/normal" className="standingAppealDSA">{tx("WMUgCX", { $link: inlineLink })}</Text>}
    </div>
  );
}

interface AppealDetails {
  dsa: boolean;
  signal: AppealSignal;
  input: string;
  setInput: (input: string) => void;
}

function SignalPicker({ signal, setSignal, dsa, input, setInput }: AppealDetails & { setSignal: (signal: AppealSignal) => void }) {
  return (
    <div className="standingAppealSignal">
      <RadioGroup
        aria-label={t("VEcRhw")}
        options={signals.map((value) => ({ value: String(value), label: reason(value) }))}
        value={String(signal)}
        onChange={(value) => {
          setSignal(Number(value) as AppealSignal);
          if (value !== "3") setInput("");
        }}
      />
      {dsa && signal === 3 && (
        <>
          <TextArea rows={4} maxLength={1024} aria-label={t("bQrZIN")} placeholder={t("bQrZIN")} value={input} onChange={setInput} autoFocus />
          <Text variant="body-sm/normal" color="text-muted">{t("xfNY3L")}</Text>
        </>
      )}
      <Text variant="body-sm/normal" className="standingAppealDisclaimer">{tx("8k9GCW", { $link: inlineLink })}</Text>
    </div>
  );
}

function ReviewSummary({ signal, dsa, input, setInput, description, pending }: AppealDetails & { description: string; pending: boolean }) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <ul className="standingAppealSummary">
        <li><Text tag="span" color="text-strong">{reason(signal)}</Text></li>
        {dsa && input && <li><Text tag="span" color="text-strong">{input}</Text></li>}
      </ul>
      {dsa && (
        <>
          <button type="button" className="standingAppealEdit wc-focus-ring" disabled={pending} aria-expanded={editing} onClick={() => setEditing(!editing)}>
            <Text tag="span" variant="heading-sm/medium" color="text-link">{input ? t("tnE3bZ") : t("uoQFIp")}</Text>
          </button>
          {editing && <TextArea className="standingAppealInput" maxLength={1024} aria-label={t("bQrZIN")} disabled={pending} value={input} onChange={setInput} />}
        </>
      )}
      <Policy description={description} />
      <Text variant="body-xs/medium" className="standingAppealNotice">{t("d6qgY/")}</Text>
    </>
  );
}

function ReviewResources() {
  return (
    <div className="standingAppealSent">
      <Heading variant="heading-sm/semibold">{t("9BRc1N")}</Heading>
      <div className="standingAppealLinks">
        <AppealLink href="https://discord.com/guidelines">{t("PxL38B")}</AppealLink>
        <AppealLink href="https://support.discord.com/hc/articles/18210965981847">{t("qC3XKa")}</AppealLink>
      </div>
    </div>
  );
}

type Step = "policy" | "signal" | "confirm" | "sent";
interface StandingAppealProps {
  standing: AccountStanding;
  violation: Violation;
  evidence: ReactNode;
  onSubmitted: () => void;
  onClose: () => void;
}

function useAppealSubmission(standing: AccountStanding, violation: Violation, onSubmitted: () => void) {
  const [step, setStep] = useState<Step>("policy");
  const [signal, setSignal] = useState<AppealSignal>(0);
  const [input, setInput] = useState("");
  const [request, setRequest] = useState<"idle" | "pending" | "failed" | "deflected">("idle");
  const locked = useRef(false);

  function onClosing() {
    if (locked.current) return false;
    locked.current = true;
  }

  async function submit() {
    if (locked.current) return;
    if (appealRoute(standing, violation) !== "appeal") {
      setStep("policy");
      return;
    }
    locked.current = true;
    setRequest("pending");
    try {
      await requestReview(standing, violation.id, signal, standing.is_dsa_eligible ? input : "");
    } catch (error) {
      setRequest(error instanceof DiscordAPIError && error.code === 522001 ? "deflected" : "failed");
      return;
    } finally {
      locked.current = false;
    }
    setRequest("idle");
    setInput("");
    setStep("sent");
    onSubmitted();
  }

  return { step, setStep, signal, setSignal, input, setInput, request, setRequest, onClosing, submit };
}

export function StandingAppeal({ standing, violation, evidence, onSubmitted, onClose }: StandingAppealProps) {
  const { step, setStep, signal, setSignal, input, setInput, request, setRequest, onClosing, submit } = useAppealSubmission(standing, violation, onSubmitted);
  const pending = request === "pending";
  const route = appealRoute(standing, violation);
  const inApp = route === "appeal" && supportsInAppReview(violation);
  const dsa = standing.is_dsa_eligible;
  let title: ReactNode = t("C5q+pW");
  let subtitle: string;
  let body: ReactNode;
  let footer: ReactNode;
  if (step === "sent") {
    title = <><img className="standingAppealIcon" src={assetURL("60e9812b94a3894e.png")} alt="" />{t("QMbTSu")}</>;
    subtitle = t("Qdx8AP");
    body = <ReviewResources />;
    footer = <Button onClick={onClose}>{t("i4jeWR")}</Button>;
  } else if (route === "expired" || route === "appealed") {
    subtitle = route === "expired" ? t("PHriyz") : t("I2H0/E");
    if (route === "expired") body = <Text variant="body-sm/normal" color="text-muted">{t("YsxY1D")}</Text>;
  } else if (step === "policy" || !inApp) {
    subtitle = t("URt7VI");
    body = <PolicyOverview violation={violation} evidence={evidence} showDSA={inApp && dsa} />;
    if (inApp) footer = <Button onClick={() => setStep("signal")}>{t("PDTjLN")}</Button>;
  } else if (step === "signal") {
    subtitle = t("VEcRhw");
    body = <SignalPicker signal={signal} setSignal={setSignal} dsa={dsa} input={input} setInput={setInput} />;
    footer = (
      <>
        <Button variant="secondary" onClick={() => setStep("policy")}>{t("13/7kX")}</Button>
        <Button onClick={() => setStep("confirm")}>{t("PDTjLN")}</Button>
      </>
    );
  } else {
    subtitle = t("G2g/g5");
    body = <ReviewSummary signal={signal} dsa={dsa} input={input} setInput={setInput} pending={pending} description={violation.description} />;
    footer = (
      <>
        {(request === "failed" || request === "deflected") && (
          <Text role="alert" className="standingAppealError" color="text-feedback-critical">{request === "deflected" ? t("0qyXXH") : t("aPmsx3")}</Text>
        )}
        <Button variant="danger" submitting={pending} onClick={submit}>{t("geKm7t")}</Button>
        <Button variant="secondary" disabled={pending} onClick={() => { setRequest("idle"); setStep("signal"); }}>{t("13/7kX")}</Button>
      </>
    );
  }

  return (
    <Modal className="standingAppeal" size="dynamic" title={title} subtitle={subtitle} footer={footer} onClosing={onClosing} onClose={onClose}>
      {body}
    </Modal>
  );
}
