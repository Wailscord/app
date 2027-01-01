import { useEffect, useRef, useState } from "react";
import { Anchor, Button, ConfirmModal, Heading, Modal, Text, useFocusLock } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { showToast } from "@/extensions/registry";
import { t, tx, type MessageKey, type TagHandler } from "@/i18n";
import { LinkExternalSmallIcon } from "@/icons";
import { AppService, errorText, proxied } from "@/platform/native";
import type { DiscordError } from "@/platform/types";
import type { CurrentUser } from "@/discord/types";
import { Captcha } from "@/screens/Login/Captcha";
import { createAccountCredentialsSession } from "@/stores/accountCredentials";
import { mustUpdatePassword, useLoginActions } from "@/stores/loginActions";
import { requiredVerifications, useRequiredAction, type VerificationType } from "@/stores/requiredAction";
import { useCurrentUser } from "@/stores/user";
import { AccountCredentialsHost } from "@/views/settings/AccountCredentials";
import { VerificationDialog } from "@/views/settings/ResendVerification";
import { SafetyFlow } from "./SafetyFlow";
import { VerifyEmail } from "./VerifyEmail";
import "./verification.css";

const helpCenterURL = "https://support.discord.com/hc/articles/6181726888215";
const supportURL = "https://support.discord.com/hc/requests/new";
const agreementsGraphic = "https://cdn.discordapp.com/assets/content/c92ddc6e60cbb4934debf8ee99ddd9be4bab2f0f3f66bccd2d672c128e3561b9.svg";
const captcha: DiscordError = { captcha_service: "recaptcha", captcha_sitekey: "6Lef5iQTAAAAAKeIvIY-DeexoO3gj7ryl9rLMEnn" };
const link: TagHandler = (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor>;
const buttons: Record<Exclude<VerificationType, "captcha">, MessageKey> = {
  email: "1MPz27", phone: "mjJeco", reverify_email: "nmdPFX", reverify_phone: "of2125",
};
const agreements = [
  ["iw0hFi", "https://discord.com/terms"], ["36klnD", "https://discord.com/terms/paid-services-terms"],
  ["TquFBF", "https://discord.com/privacy"], ["ia96Tb", "https://discord.com/guidelines"],
] as const;

function Agreements({ userId }: { userId: string }) {
  const [busy, setBusy] = useState(false);
  async function agree() {
    if (busy) return;
    setBusy(true);
    const session = createAccountCredentialsSession(userId);
    try { await session.acceptAgreements(); }
    catch { setBusy(false); }
    finally { session.close(); }
  }
  return <IllustratedModal title={t("7glvXu")} subtitle={t("+USXQE")} graphic={proxied(agreementsGraphic)} dismissable={false} onClose={() => undefined}
    footer={<Button fullWidth autoFocus submitting={busy} onClick={() => void agree()}>{t("+TBKL1")}</Button>}>
    <div className="agreements">
      <Text className="agreementsText">{tx("CN0Hvb", { url: "https://discord.com/safety/important-policy-updates", $link: link })}</Text>
      <ul className="agreementsLinks">{agreements.map(([key, url]) => <li key={key}>{tx(key, { url, $link: link })} <LinkExternalSmallIcon size="sm" /></li>)}</ul>
    </div>
  </IllustratedModal>;
}

function CaptchaCheck({ userId }: { userId: string }) {
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  async function verify(key: string) {
    setBusy(true);
    const session = createAccountCredentialsSession(userId);
    try { await session.verifyCaptcha(key); }
    catch { setAttempt((n) => n + 1); }
    finally { session.close(); setBusy(false); }
  }
  return <Captcha key={attempt} challenge={captcha} busy={busy} onSolved={({ key }) => void verify(key)} onCancel={() => setAttempt((n) => n + 1)} />;
}

type Dialog = "email" | "phone" | "logout" | "phone-verified";

function VerificationScreen({ user, types }: { user: CurrentUser; types: VerificationType[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [dialog, setDialog] = useState<Dialog>();
  const previous = useRef(types);
  useFocusLock(ref);
  useEffect(() => {
    if (previous.current[0] === "phone" && types[0] === "email") setDialog("phone-verified");
    previous.current = types;
  }, [types]);
  useEffect(() => { if (user.verified) setDialog((open) => open === "email" ? undefined : open); }, [user.verified]);
  const close = () => setDialog(undefined);
  const logOut: TagHandler = (children, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={() => setDialog("logout")}>{children}</button>;
  return <>
    <div ref={ref} className="requiredVerification" role="dialog" aria-modal aria-labelledby="required-verification" tabIndex={-1}>
      <div className="requiredVerificationBody">
        <div className="requiredVerificationText">
          <Heading id="required-verification" variant="heading-xl/medium">{t("Iz0kDg")}</Heading>
          <Text>{tx("0rqMV5", { helpCenterURL, $link: link })}</Text>
        </div>
        {types.map((type) => type === "captcha" ? <CaptchaCheck key={type} userId={user.id} />
          : <Button key={type} onClick={() => setDialog(type === "phone" || type === "reverify_phone" ? "phone" : "email")}>{t(buttons[type])}</Button>)}
      </div>
      <div className="requiredVerificationFooter">
        <Text variant="body-sm/normal" color="text-muted">{t("qqYun3")}</Text>
        <div>
          <Text variant="body-sm/semibold">{tx("WL51ZR", { supportURL, $link: link })}</Text>
          <Text color="text-muted" className="requiredVerificationBullet">•</Text>
          <Text variant="body-sm/semibold">{tx("Hv7ztc", { $link: logOut })}</Text>
        </div>
      </div>
    </div>
    {dialog === "email" && <VerifyEmail user={user} canChange={!types.includes("reverify_email")} onClose={close} />}
    {dialog === "phone" && <VerificationDialog action="phone" onClose={close} />}
    {dialog === "phone-verified" && <Modal size="small" title={t("KLnLIP")} subtitle={t("XGbCq3")} onClose={() => setDialog("email")}
      footer={<Button autoFocus onClick={() => setDialog("email")}>{t("3oK4qw")}</Button>} />}
    {dialog === "logout" && <ConfirmModal title={t("2jxGer")} subtitle={t("SUnWBB")} confirmText={t("2jxGer")} cancelText={t("ETE/oC")} onClose={close}
      onConfirm={() => AppService.logout(user.id).catch((error) => showToast(errorText(error), { kind: "error" }))} />}
  </>;
}

export function useVerificationRequired() {
  return useRequiredAction((state) => state.action === "REQUIRE_SAFETY_FLOWS" || requiredVerifications(state.action).length > 0);
}

function PasswordRequirement({ userId }: { userId: string }) {
  const required = useLoginActions(() => mustUpdatePassword(userId));
  const attempted = useLoginActions((state) => state.attempted === userId);
  const logout = () => void AppService.logout(userId).catch((error) => showToast(errorText(error), { kind: "error" }));
  useEffect(() => { if (required && !attempted) logout(); }, [required, attempted]);
  return required && attempted ? <AccountCredentialsHost action="password" passwordOutdated onClose={() => { if (mustUpdatePassword(userId)) logout(); }} /> : null;
}

export function RequiredActionHost() {
  const user = useCurrentUser();
  const action = useRequiredAction((state) => state.action);
  if (!user) return null;
  if (action === "AGREEMENTS") return <Agreements key={user.id} userId={user.id} />;
  if (action === "REQUIRE_SAFETY_FLOWS") return <SafetyFlow key={user.id} userId={user.id} />;
  const types = requiredVerifications(action);
  return types.length ? <VerificationScreen key={user.id} user={user} types={types} /> : <PasswordRequirement key={user.id} userId={user.id} />;
}
