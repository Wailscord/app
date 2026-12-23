import { useEffect, useState } from "react";
import { Browser } from "@wailsio/runtime";
import { Anchor, Button, Modal, Spinner, Text } from "@/components/common";
import { t } from "@/i18n";
import type { CurrentUser } from "@/discord/types";
import { errorText, isMock } from "@/platform/native";
import { resendVerificationEmail } from "@/stores/actions/account";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { DiscordAPIError } from "@/stores/actions/messages";
import { giftRejection, resolveLinkedGift, type GiftLookup } from "@/stores/actions/giftRedemption";
import { getCurrentUserId, useCurrentUser } from "@/stores/user";
import { AccountManager } from "@/views/accounts/Accounts";
import { openModal } from "@/views/menus/shared";
import { AcceptGift } from "@/views/settings/RedeemGift";
import { GIFT_HELP } from "./giftImages";

function VerifyFirst({ user, close }: { user: CurrentUser; close: () => void }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle"), [error, setError] = useState("");
  async function send() {
    setState("sending"); setError("");
    try { await resendVerificationEmail(user.id); setState("sent"); }
    catch (reason) { setState("idle"); setError(errorText(reason)); }
  }
  return <Modal title={t("ivLUf/", { username: user.username })} subtitle={t("8Su18+")} size="small" onClose={close}
    footer={<Button fullWidth disabled={state === "sent"} submitting={state === "sending"} onClick={() => void send()}>{t(state === "sent" ? "CMa9Rv" : "lm1UKt")}</Button>}>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </Modal>;
}

export function GiftLinkModal({ code, close }: { code: string; close: () => void }) {
  const [open] = useState({ current: true });
  const [session] = useState(() => privatePanelSession(() => open.current));
  const [result, setResult] = useState<GiftLookup>();
  const [error, setError] = useState<unknown>(), user = useCurrentUser();
  useEffect(() => {
    let active = true;
    open.current = true;
    resolveLinkedGift(session, code).then((found) => {
      if (!active) return;
      if (found.kind !== "promotion") { setResult(found); return; }
      if (!isMock) void Browser.OpenURL(found.url);
      close();
    }, (reason: unknown) => { if (active) setError(reason ?? new Error()); });
    return () => { active = false; open.current = false; };
  }, [session, code, close, open]);
  if (result && user && !user.verified) return <VerifyFirst user={user} close={close} />;
  if (result?.kind === "gift") return <AcceptGift session={session} result={result} close={close} onWrongAccount={() => {
    const account = getCurrentUserId();
    close();
    if (account) openModal((done) => <AccountManager currentId={account} onClose={done} />);
  }} />;
  if (!error) return <Modal title={t("b3lf1c")} size="small" onClose={close}><Spinner /></Modal>;
  const missing = error instanceof DiscordAPIError && error.status === 404;
  return <Modal title={t("KPowgn")} subtitle={missing ? t("j8734b") : giftRejection(error)} size="small" onClose={close}
    footer={<Button fullWidth onClick={close}>{t("BddRzS")}</Button>}>
    <Anchor href={GIFT_HELP}>{t("/CjuXF")}</Anchor>
  </Modal>;
}
