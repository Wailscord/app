import { useLayoutEffect, useState, type ReactNode } from "react";
import { Avatar, Button, Heading, Modal, Spinner, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { getRoute } from "@/router";
import { watchGuardianAge } from "@/stores/actions/ageGroup";
import { DiscordAPIError } from "@/stores/actions/messages";
import { familyIsParent, fetchFamilyCenter, inspectFamilyConnection, useFamilyCenter } from "@/stores/familyCenter";
import { useCurrentUser } from "@/stores/user";
import { clearPendingFamilyConnection, getPendingFamilyConnection } from "@/stores/familyPendingConnection";
import { displayAvatarURL } from "@/utils";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { AgeVerification, type FamilyVerificationHost } from "./AgeVerification";
import { FamilyDisclosure } from "./Connections";
import { FAMILY_HELP, PARENT_HELP } from "./shared";
import type { FamilyIdentity } from "./types";

interface Props {
  invitation: { teenId: string; linkCode: string };
  onClose(): void;
  isCurrent?(): boolean;
  verificationHost?: FamilyVerificationHost;
}

type Step =
  | { kind: "loading" }
  | { kind: "sent" }
  | { kind: "error"; code: number }
  | { kind: "request"; teen?: FamilyIdentity; send(): Promise<void> }
  | { kind: "confirm" | "blocked"; teen?: FamilyIdentity; watch: ReturnType<typeof watchGuardianAge>; waiting: boolean };

function useInvitation(invitation: Props["invitation"], isCurrent?: Props["isCurrent"]) {
  const [step, setStep] = useState<Step>({ kind: "loading" });
  useLayoutEffect(() => {
    let mounted = true;
    let sent = false;
    let watch: ReturnType<typeof watchGuardianAge> | undefined;
    const current = () => {
      const route = getRoute();
      return mounted && (isCurrent ? isCurrent() : route.name === "family-center" && route.connection === invitation) &&
        (sent || getPendingFamilyConnection() === invitation);
    };
    const failed = (error?: unknown) => {
      if (current()) setStep({ kind: "error", code: error instanceof DiscordAPIError ? error.code ?? 0 : 0 });
    };
    const inspect = async () => {
      setStep({ kind: "loading" });
      try {
        const { result, send } = await inspectFamilyConnection(invitation.teenId, invitation.linkCode, current);
        if (!current()) return;
        if ("invalid_link_code" in result) return setStep({ kind: "error", code: 290007 });
        if ("already_connected" in result) return setStep({ kind: "error", code: 290003 });
        const teen = "teen_identity" in result ? result.teen_identity : undefined;
        if (send) {
          setStep({ kind: "request", teen, async send() {
            try {
              await send();
              if (current()) {
                sent = true;
                clearPendingFamilyConnection(invitation);
                setStep({ kind: "sent" });
              }
            } catch (error) { failed(error); }
          } });
          return;
        }
        watch = watchGuardianAge((waiting) => {
          setStep((step) => "watch" in step && step.watch === watch ? { ...step, waiting } : step);
        }, () => {
          if (!current()) return;
          void fetchFamilyCenter().catch(() => undefined);
          void inspect();
        }, failed);
        setStep({ kind: "verified_teen_blocked" in result ? "blocked" : "confirm", teen, watch, waiting: false });
      } catch (error) { failed(error); }
    };
    void inspect();
    return () => { mounted = false; watch?.close(); };
  }, [invitation, isCurrent]);
  return step;
}

function RequestHeader({ teen }: { teen?: FamilyIdentity }) {
  const me = useCurrentUser();
  if (!teen) return <Heading className="familyGuardianFallback" variant="heading-xl/semibold">{t("GH11eI")}</Heading>;
  const username = teen.global_name ?? teen.username;
  return <div className="familyGuardianIdentity">
    <div className="familyGuardianPair">
      {me && <Avatar size={48} src={displayAvatarURL(me, undefined, undefined)} aria-label={t("kFj4h1", { name: me.global_name ?? me.username })} />}
      <span aria-hidden="true"><i /><i /><i /></span>
      <Avatar size={48} src={displayAvatarURL({ ...teen, discriminator: "0" }, undefined, undefined)} aria-label={t("kFj4h1", { name: username })} />
    </div>
    <Heading variant="heading-xl/semibold">{t("sMmIbm")}</Heading>
    <Heading variant="heading-xl/semibold">{username}</Heading>
    <Text variant="body-sm/normal" color="text-muted">{t("yiUJNU", { username })}</Text>
  </div>;
}

function failure(code: number, parent: boolean, email?: string | null): [string, ReactNode] {
  switch (code) {
    case 290007: return [t("ewSb6o"), t("jcUN2F")];
    case 290005: return [t("tu0MRv"), email ? t("xNEkdx", { email }) : t("Xyjnwn")];
    case 290003: return [t("kRqAlZ"), t("xnLm1j")];
    case 290002: return parent ? [t("bS5x94"), tx("GKzqWi", { link: PARENT_HELP })] : [t("MzX4RP"), tx("69F+eS", { link: FAMILY_HELP })];
    case 290000: return [t("W9JLJh"), tx("On5iRI", { link: "https://support.discord.com/hc/requests/new?ticket_form_id=360000029731" })];
    default: return [t("nGX8Co"), t("Uss2dn")];
  }
}

export function FamilyConnectionDialog({ invitation, onClose, isCurrent, verificationHost }: Props) {
  const step = useInvitation(invitation, isCurrent);
  const [verifying, setVerifying] = useState<ReturnType<typeof watchGuardianAge> | null>(null);
  const user = useCurrentUser(), hideInfo = useStreamerMode(hidePersonalInformation);
  const parent = useFamilyCenter(familyIsParent), busy = useFamilyCenter((state) => state.busy);
  const email = hideInfo ? undefined : user?.email;
  if (step.kind === "request") return <Modal aria-label={t("sMmIbm")} className="familyGuardianRequest" onClose={onClose}
    onClosing={() => busy === "request" ? false : undefined} footer={<>
      <Button variant="secondary" disabled={busy === "request"} onClick={onClose}>{t("ETE/oC")}</Button>
      <Button submitting={busy === "request"} disabled={busy != null} onClick={() => void step.send()}>{t("ISg34l")}</Button>
    </>}>
    <RequestHeader teen={step.teen} />
    <FamilyDisclosure />
  </Modal>;
  if (step.kind === "loading" || "watch" in step && step.waiting && verifying !== step.watch) {
    return <Modal aria-label={t("GH11eI")} size="small" onClose={onClose} className="familyGuardianLoading">
      <div><Spinner aria-label={t("pfChQr")} /></div>
    </Modal>;
  }
  if (step.kind === "error") {
    const [title, subtitle] = failure(step.code, parent, email);
    return <Modal title={title} subtitle={subtitle} size="small" onClose={onClose}
      footer={<Button onClick={onClose}>{t(step.code === 290007 ? "WAI6xu" : "cpT0Cq")}</Button>} />;
  }
  if (step.kind === "sent") return <Modal aria-label={t("EpwfZl")} size="small" className="familyGuardianNotice" onClose={onClose}
    footer={<Button onClick={onClose}>{t("cpT0Cq")}</Button>}>
    <img alt="" src={proxied("https://cdn.discordapp.com/assets/content/88cde2b0ab4c8015cee8fdb8732b85b01df4fc78a75b3aa5e621539ea94b1803.svg")} />
    <Heading variant="heading-xl/semibold">{t("EpwfZl")}</Heading>
    <Text color="text-subtle">{email ? t("dVtWId", { email }) : t("Xyjnwn")}</Text>
  </Modal>;
  const verify = () => setVerifying(step.watch);
  const title = t("pQQMJ7", { username: step.teen?.global_name ?? step.teen?.username ?? "" });
  return <>
    {step.kind === "blocked" ? <Modal title={t("BQFHXW")} size="small" onClose={onClose}
      subtitle={tx("WDjaKn", { $link: (content, key) => <button key={key} className="familyGuardianRetry" onClick={verify}>{content}</button> })}
      footer={<Button onClick={onClose}>{t("NX+WJN")}</Button>} /> :
      <Modal aria-label={title} className="familyGuardianNotice" onClose={onClose} footer={<>
        <Button variant="secondary" onClick={onClose}>{t("oEAioF")}</Button>
        <Button onClick={verify}>{t("cI+bc/")}</Button>
      </>}>
        <img alt="" src={proxied("https://cdn.discordapp.com/assets/content/44bd4374a38e08c34fd75fe1140d58962ea08af99b619592b7f259cad5944d4a.svg")} />
        <Heading variant="heading-xl/semibold">{title}</Heading>
        <Text color="text-subtle">{tx("0o3yg8", { link: FAMILY_HELP })}</Text>
      </Modal>}
    {verifying === step.watch && <AgeVerification methodLifecycle={verifying} onClose={() => { verifying.cancel(); setVerifying(null); }} host={verificationHost} />}
  </>;
}
