import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Button, Heading, Spinner, Text } from "@/components/common";
import { proxied } from "@/platform/native";
import type { CaptchaSolution, DiscordError } from "@/platform/types";
import { t } from "@/i18n";
import { mountCaptcha, type ChallengeState } from "./captchaFrame";

export const captchaGraphic = () => proxied("https://discord.com/assets/a1c385fb82c39bab.svg");

export interface CaptchaProps {
  challenge: DiscordError;
  loginPrompt?: string;
  ticket?: string;
  signal?: AbortSignal;
  onSolved: (solution: CaptchaSolution) => void;
  onCancel: () => void;
  busy: boolean;
}

type ChallengeProps = Omit<CaptchaProps, "onCancel">;

export function CaptchaChallenge({ challenge, loginPrompt, ticket, signal, onSolved, busy }: ChallengeProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<ChallengeState>("loading");
  const [attempt, setAttempt] = useState(0);
  const solved = useEffectEvent(onSolved);
  useLayoutEffect(() => {
    if (busy || !ref.current) return;
    return mountCaptcha(ref.current, { challenge, loginPrompt, ticket, signal, title: t("wjVOPz"), state: setState, solved });
  }, [challenge, loginPrompt, ticket, signal, busy, attempt]);

  const loading = busy || state === "loading";
  return <div className="captchaContainer">
    <div className={state === "expanded" ? "captchaFrame captchaFrameExpanded" : "captchaFrame"} ref={ref} />
    {loading && <Spinner type="spinningCircle" aria-label={t("pfChQr")} />}
    {!loading && (state === "unsupported" || state === "failed") && <>
      <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{t(state === "unsupported" ? "hxaxdR" : "HQdHg6")}</Text>
      {state === "failed" && <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>{t("w3ND8L")}</Button>}
    </>}
  </div>;
}

export function Captcha({ onCancel, ...challenge }: CaptchaProps) {
  return <div className="captchaStep centeringWrapper">
    <img className="captchaGraphic" src={captchaGraphic()} alt="" />
    <Heading variant="heading-xl/semibold" className="authTitle">{t("FpoiHe")}</Heading>
    <Text variant="body-md/normal" color="text-muted">{t("/CidxO")}</Text>
    <CaptchaChallenge {...challenge} />
    <div className="mfaFooter">
      <Button variant="secondary" onClick={onCancel} disabled={challenge.busy}>{t("1MrpWO")}</Button>
    </div>
  </div>;
}
